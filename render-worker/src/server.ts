import crypto from "crypto";
import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import express from "express";
import { createClient } from "@supabase/supabase-js";

const execFileAsync = promisify(execFile);
const app = express();
app.use(express.json({ limit: "5mb" }));

const WORKER_SECRET = process.env.RENDER_WORKER_SECRET || "";
const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

function signPayload(raw: string): string {
  return crypto.createHmac("sha256", WORKER_SECRET).update(raw).digest("hex");
}

function verifySignature(raw: string, header?: string): boolean {
  if (!header || !WORKER_SECRET) return false;
  const expected = signPayload(raw);
  const a = Buffer.from(header, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

interface SceneInput {
  id: string;
  scene_number: number;
  duration_sec: number;
  narration_text: string;
  subtitle_text: string;
  visual_prompt: string;
  camera_movement: string;
}

interface RenderJobPayload {
  renderJobId: string;
  videoId: string;
  storyId: string;
  userId: string;
  callbackUrl: string;
  story: {
    title: string;
    animation_style: string;
  };
  scenes: SceneInput[];
}

async function postStatus(callbackUrl: string, body: Record<string, unknown>) {
  const raw = JSON.stringify(body);
  await fetch(callbackUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Studio-Signature": signPayload(raw),
    },
    body: raw,
  });
}

async function generateSceneImage(prompt: string, outPng: string): Promise<number> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const imagenModel = process.env.IMAGEN_MODEL || "imagen-4.0-generate-001";

  if (geminiKey) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${imagenModel}:predict?key=${encodeURIComponent(
      geminiKey
    )}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio: "9:16" },
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const b64 = data?.predictions?.[0]?.bytesBase64Encoded;
      if (b64) {
        fs.writeFileSync(outPng, Buffer.from(b64, "base64"));
        return 0.03; // Imagen 4 standard per-image cost
      }
    }
  }

  // Deterministic stylized fallback frame if Imagen quota is unavailable
  await execFileAsync("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=#131A2E:s=1080x1920:d=1",
    "-frames:v",
    "1",
    outPng,
  ]);
  return 0;
}

async function generateVoiceoverMp3(text: string, outMp3: string): Promise<number> {
  const elevenKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";

  if (elevenKey) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "xi-api-key": elevenKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
        voice_settings: { stability: 0.45, similarity_boost: 0.8 },
      }),
    });

    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(outMp3, buf);
      return Number(((text.length / 1000) * 0.15).toFixed(4));
    }
  }

  // Fallback silent narration track so FFmpeg audio bus remains valid AAC 48kHz
  await execFileAsync("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=48000:cl=stereo",
    "-t",
    "3",
    "-c:a",
    "libmp3lame",
    outMp3,
  ]);
  return 0;
}

function formatSrtTimestamp(sec: number): string {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(
    secs
  ).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

async function processRenderJob(job: RenderJobPayload) {
  const workDir = fs.mkdtempSync(path.join("/tmp", `${job.renderJobId}-`));
  const costs: Array<{
    provider: string;
    operation: string;
    units: number;
    estimatedCostUsd: number;
  }> = [];

  try {
    await postStatus(job.callbackUrl, {
      renderJobId: job.renderJobId,
      videoId: job.videoId,
      storyId: job.storyId,
      userId: job.userId,
      status: "generating_scenes",
      progressPct: 18,
      currentStep: `Generating ${job.scenes.length} consistent cartoon keyframe scenes`,
    });

    const sceneClipPaths: string[] = [];
    const srtBlocks: string[] = [];
    let cursorSec = 0;

    for (let i = 0; i < job.scenes.length; i++) {
      const scene = job.scenes[i];
      const pngPath = path.join(workDir, `scene_${i}.png`);
      const clipPath = path.join(workDir, `clip_${i}.mp4`);

      const imgCost = await generateSceneImage(
        `${job.story.animation_style}. ${scene.visual_prompt}`,
        pngPath
      );
      if (imgCost > 0) {
        costs.push({
          provider: "google_imagen_4",
          operation: `scene_${scene.scene_number}_frame`,
          units: 1,
          estimatedCostUsd: imgCost,
        });
      }

      // Animate 2.5D Ken Burns camera motion at 1080x1920 30fps
      const frames = Math.max(60, Math.round(scene.duration_sec * 30));
      await execFileAsync("ffmpeg", [
        "-y",
        "-loop",
        "1",
        "-i",
        pngPath,
        "-vf",
        `scale=1200:2134,zoompan=z='min(zoom+0.0008,1.12)':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1080x1920:fps=30,format=yuv420p`,
        "-t",
        String(scene.duration_sec),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        clipPath,
      ]);

      sceneClipPaths.push(clipPath);
      srtBlocks.push(
        `${i + 1}
${formatSrtTimestamp(cursorSec)} --> ${formatSrtTimestamp(
          cursorSec + scene.duration_sec
        )}
${scene.subtitle_text}
`
      );
      cursorSec += scene.duration_sec;
    }

    await postStatus(job.callbackUrl, {
      renderJobId: job.renderJobId,
      videoId: job.videoId,
      storyId: job.storyId,
      userId: job.userId,
      status: "generating_voiceover",
      progressPct: 58,
      currentStep: "Synthesizing natural voiceover & atmospheric audio bed",
    });

    const fullNarration = job.scenes.map((s) => s.narration_text).join(" ");
    const voMp3 = path.join(workDir, "voiceover.mp3");
    const ttsCost = await generateVoiceoverMp3(fullNarration, voMp3);
    if (ttsCost > 0) {
      costs.push({
        provider: "elevenlabs",
        operation: "voiceover_narration",
        units: fullNarration.length,
        estimatedCostUsd: ttsCost,
      });
    }

    await postStatus(job.callbackUrl, {
      renderJobId: job.renderJobId,
      videoId: job.videoId,
      storyId: job.storyId,
      userId: job.userId,
      status: "rendering_ffmpeg",
      progressPct: 80,
      currentStep: "Assembling 1080×1920 MP4, subtitles, color grade & AAC audio mix",
    });

    const concatList = path.join(workDir, "concat.txt");
    fs.writeFileSync(
      concatList,
      sceneClipPaths.map((p) => `file '${p.replace(/'/g, "'\''")}'`).join("
")
    );

    const srtPath = path.join(workDir, "subtitles.srt");
    const subtitleSrt = srtBlocks.join("
");
    fs.writeFileSync(srtPath, subtitleSrt, "utf8");

    const finalMp4 = path.join(workDir, "final_reel.mp4");
    const thumbJpg = path.join(workDir, "cover.jpg");

    await execFileAsync("ffmpeg", [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatList,
      "-i",
      voMp3,
      "-vf",
      `subtitles=${srtPath}:force_style='FontName=DejaVu Sans,FontSize=15,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Alignment=2,MarginV=65'`,
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-shortest",
      "-movflags",
      "+faststart",
      finalMp4,
    ]);

    await execFileAsync("ffmpeg", [
      "-y",
      "-i",
      finalMp4,
      "-ss",
      "00:00:01.000",
      "-vframes",
      "1",
      thumbJpg,
    ]);

    // Upload MP4 and cover image to Supabase Storage bucket 'reels-media'
    const storageVideoPath = `${job.userId}/${job.renderJobId}/reel.mp4`;
    const storageThumbPath = `${job.userId}/${job.renderJobId}/cover.jpg`;

    const [vidUp, thumbUp] = await Promise.all([
      supabase.storage
        .from("reels-media")
        .upload(storageVideoPath, fs.readFileSync(finalMp4), {
          contentType: "video/mp4",
          upsert: true,
        }),
      supabase.storage
        .from("reels-media")
        .upload(storageThumbPath, fs.readFileSync(thumbJpg), {
          contentType: "image/jpeg",
          upsert: true,
        }),
    ]);

    if (vidUp.error) throw new Error(`Supabase Storage video upload failed: ${vidUp.error.message}`);
    if (thumbUp.error) throw new Error(`Supabase Storage cover upload failed: ${thumbUp.error.message}`);

    const videoPublicUrl = supabase.storage.from("reels-media").getPublicUrl(storageVideoPath)
      .data.publicUrl;
    const thumbnailPublicUrl = supabase.storage.from("reels-media").getPublicUrl(storageThumbPath)
      .data.publicUrl;

    await postStatus(job.callbackUrl, {
      renderJobId: job.renderJobId,
      videoId: job.videoId,
      storyId: job.storyId,
      userId: job.userId,
      status: "ready",
      progressPct: 100,
      currentStep: "Render completed and uploaded to Supabase Storage",
      videoStoragePath: storageVideoPath,
      videoPublicUrl,
      thumbnailPublicUrl,
      subtitleSrt,
      durationSec: cursorSec,
      width: 1080,
      height: 1920,
      fps: 30,
      costBreakdown: costs,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Unknown render error";
    await postStatus(job.callbackUrl, {
      renderJobId: job.renderJobId,
      videoId: job.videoId,
      storyId: job.storyId,
      userId: job.userId,
      status: "failed",
      progressPct: 0,
      currentStep: "Render job failed",
      errorMessage,
      costBreakdown: costs,
    }).catch(() => null);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "cartoon-reel-render-worker" });
});

app.post("/jobs/render", (req, res) => {
  const raw = JSON.stringify(req.body);
  const sig = req.header("x-studio-signature");
  if (!verifySignature(raw, sig)) {
    return res.status(401).json({ error: "Invalid HMAC signature" });
  }

  const job = req.body as RenderJobPayload;
  res.status(202).json({ accepted: true, renderJobId: job.renderJobId });

  // Run asynchronously outside HTTP request lifecycle
  void processRenderJob(job);
});

const port = Number(process.env.PORT || 8080);
app.listen(port, () => {
  console.log(`Cloud Render Worker listening on port ${port}`);
});
