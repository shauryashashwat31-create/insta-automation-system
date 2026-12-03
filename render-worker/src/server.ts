
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import express from "express";
import { createClient } from "@supabase/supabase-js";

const execFileAsync = promisify(execFile);

// =====================================================
// ENVIRONMENT CONFIGURATION
// =====================================================

const PORT = Number(process.env.PORT || 8080);
const WORKER_SECRET = process.env.RENDER_WORKER_SECRET || "";
const REDIS_URL = process.env.REDIS_URL || "";
const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!WORKER_SECRET) {
  throw new Error("RENDER_WORKER_SECRET is missing");
}

if (!REDIS_URL) {
  throw new Error("REDIS_URL is missing");
}

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("Supabase environment variables are missing");
}

const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY
);

const app = express();

// =====================================================
// REDIS CONNECTION
// =====================================================

const redisConnection = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
});

redisConnection.on("connect", () => {
  console.log("Redis connected");
});

redisConnection.on("error", (error) => {
  console.error("Redis connection error:", error);
});

// =====================================================
// SECURITY / HMAC
// =====================================================

function signPayload(raw: string): string {
  return crypto
    .createHmac("sha256", WORKER_SECRET)
    .update(raw)
    .digest("hex");
}

function verifySignature(raw: string, header?: string): boolean {
  if (!header || !WORKER_SECRET) return false;

  const expected = signPayload(raw);

  const a = Buffer.from(header, "utf8");
  const b = Buffer.from(expected, "utf8");

  return (
    a.length === b.length &&
    crypto.timingSafeEqual(a, b)
  );
}

// =====================================================
// TYPES
// =====================================================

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

// =====================================================
// CALLBACK TO VERCEL
// =====================================================

async function postStatus(
  callbackUrl: string,
  body: Record<string, unknown>
) {
  const raw = JSON.stringify(body);

  const response = await fetch(callbackUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Studio-Signature": signPayload(raw),
    },
    body: raw,
  });

  if (!response.ok) {
    throw new Error(
      `Callback failed with HTTP ${response.status}: ${await response.text()}`
    );
  }
}

// =====================================================
// IMAGE GENERATION - GEMINI IMAGEN
// =====================================================

async function generateSceneImage(
  prompt: string,
  outPng: string
): Promise<number> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const imagenModel =
    process.env.IMAGEN_MODEL || "imagen-4.0-generate-001";

  if (geminiKey) {
    const endpoint =
      `https://generativelanguage.googleapis.com/v1beta/models/${imagenModel}:predict?key=${encodeURIComponent(geminiKey)}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: "9:16",
        },
      }),
    });

    if (res.ok) {
      const data = await res.json() as any;
      const b64 = data?.predictions?.[0]?.bytesBase64Encoded;

      if (b64) {
        fs.writeFileSync(
          outPng,
          Buffer.from(b64, "base64")
        );

        return 0.03;
      }
    } else {
      console.error(
        "Imagen API error:",
        res.status,
        await res.text()
      );

      throw new Error(`Imagen API failed: ${res.status}`);
    }
  }

  // Fallback frame if no Gemini key is configured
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

// =====================================================
// VOICEOVER - ELEVENLABS
// =====================================================

async function generateVoiceoverMp3(
  text: string,
  outMp3: string
): Promise<number> {
  const elevenKey = process.env.ELEVENLABS_API_KEY;

  const voiceId =
    process.env.ELEVENLABS_VOICE_ID ||
    "21m00Tcm4TlvDq8ikWAM";

  if (elevenKey) {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": elevenKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_multilingual_v2",
          voice_settings: {
            stability: 0.45,
            similarity_boost: 0.8,
          },
        }),
      }
    );

    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());

      fs.writeFileSync(outMp3, buf);

      return Number(
        ((text.length / 1000) * 0.15).toFixed(4)
      );
    }

    console.error(
      "ElevenLabs API error:",
      res.status,
      await res.text()
    );

    throw new Error(`ElevenLabs API failed: ${res.status}`);
  }

  // Fallback silent audio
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

// =====================================================
// SUBTITLE TIMESTAMP
// =====================================================

function formatSrtTimestamp(sec: number): string {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.floor(sec % 60);

  const ms = Math.round(
    (sec - Math.floor(sec)) * 1000
  );

  return (
    `${String(hrs).padStart(2, "0")}:` +
    `${String(mins).padStart(2, "0")}:` +
    `${String(secs).padStart(2, "0")},` +
    `${String(ms).padStart(3, "0")}`
  );
}

// =====================================================
// MAIN RENDER ENGINE
// =====================================================

async function processRenderJob(job: RenderJobPayload) {
  const workDir = fs.mkdtempSync(
    path.join("/tmp", `${job.renderJobId}-`)
  );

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
      currentStep:
        `Generating ${job.scenes.length} consistent cartoon keyframe scenes`,
    });

    const sceneClipPaths: string[] = [];
    const srtBlocks: string[] = [];

    let cursorSec = 0;

    // Generate scenes
    for (let i = 0; i < job.scenes.length; i++) {
      const scene = job.scenes[i];

      const pngPath = path.join(
        workDir,
        `scene_${i}.png`
      );

      const clipPath = path.join(
        workDir,
        `clip_${i}.mp4`
      );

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

      const frames = Math.max(
        60,
        Math.round(scene.duration_sec * 30)
      );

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

    // Voiceover
    await postStatus(job.callbackUrl, {
      renderJobId: job.renderJobId,
      videoId: job.videoId,
      storyId: job.storyId,
      userId: job.userId,
      status: "generating_voiceover",
      progressPct: 58,
      currentStep:
        "Synthesizing natural voiceover & atmospheric audio bed",
    });

    const fullNarration = job.scenes
      .map((s) => s.narration_text)
      .join(" ");

    const voMp3 = path.join(
      workDir,
      "voiceover.mp3"
    );

    const ttsCost = await generateVoiceoverMp3(
      fullNarration,
      voMp3
    );

    if (ttsCost > 0) {
      costs.push({
        provider: "elevenlabs",
        operation: "voiceover_narration",
        units: fullNarration.length,
        estimatedCostUsd: ttsCost,
      });
    }

    // FFmpeg final assembly
    await postStatus(job.callbackUrl, {
      renderJobId: job.renderJobId,
      videoId: job.videoId,
      storyId: job.storyId,
      userId: job.userId,
      status: "rendering_ffmpeg",
      progressPct: 80,
      currentStep:
        "Assembling 1080x1920 MP4, subtitles, color grade & AAC audio mix",
    });

    const concatList = path.join(
      workDir,
      "concat.txt"
    );

    fs.writeFileSync(
      concatList,
      sceneClipPaths
        .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
        .join("\n")
    );

    const srtPath = path.join(
      workDir,
      "subtitles.srt"
    );

    const subtitleSrt = srtBlocks.join("\n");

    fs.writeFileSync(
      srtPath,
      subtitleSrt,
      "utf8"
    );

    const finalMp4 = path.join(
      workDir,
      "final_reel.mp4"
    );

    const thumbJpg = path.join(
      workDir,
      "cover.jpg"
    );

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

    // Thumbnail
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

    // Supabase uploads
    const storageVideoPath =
      `${job.userId}/${job.renderJobId}/reel.mp4`;

    const storageThumbPath =
      `${job.userId}/${job.renderJobId}/cover.jpg`;

    const [vidUp, thumbUp] = await Promise.all([
      supabase.storage
        .from("reels-media")
        .upload(
          storageVideoPath,
          fs.readFileSync(finalMp4),
          {
            contentType: "video/mp4",
            upsert: true,
          }
        ),

      supabase.storage
        .from("reels-media")
        .upload(
          storageThumbPath,
          fs.readFileSync(thumbJpg),
          {
            contentType: "image/jpeg",
            upsert: true,
          }
        ),
    ]);

    if (vidUp.error) {
      throw new Error(
        `Supabase video upload failed: ${vidUp.error.message}`
      );
    }

    if (thumbUp.error) {
      throw new Error(
        `Supabase cover upload failed: ${thumbUp.error.message}`
      );
    }

    const videoPublicUrl = supabase.storage
      .from("reels-media")
      .getPublicUrl(storageVideoPath).data.publicUrl;

    const thumbnailPublicUrl = supabase.storage
      .from("reels-media")
      .getPublicUrl(storageThumbPath).data.publicUrl;

    // Final ready callback
    await postStatus(job.callbackUrl, {
      renderJobId: job.renderJobId,
      videoId: job.videoId,
      storyId: job.storyId,
      userId: job.userId,
      status: "ready",
      progressPct: 100,
      currentStep:
        "Render completed and uploaded to Supabase Storage",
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

    console.log(
      "Render successfully completed:",
      job.renderJobId
    );

  } catch (error) {
    console.error(
      "Render processing error:",
      job.renderJobId,
      error
    );

    // Important: throw error so BullMQ can retry
    throw error;

  } finally {
    fs.rmSync(workDir, {
      recursive: true,
      force: true,
    });
  }
}

// =====================================================
// BULLMQ QUEUE
// =====================================================

const renderQueue = new Queue<RenderJobPayload>(
  "render-jobs",
  {
    connection: redisConnection,

    defaultJobOptions: {
      attempts: 3,

      backoff: {
        type: "exponential",
        delay: 10000,
      },

      removeOnComplete: {
        age: 86400,
        count: 500,
      },

      removeOnFail: {
        age: 604800,
      },
    },
  }
);

// =====================================================
// BULLMQ WORKER
// =====================================================

const renderWorker = new Worker<RenderJobPayload>(
  "render-jobs",

  async (queueJob) => {
    const job = queueJob.data;

    console.log(
      "Starting render job:",
      job.renderJobId,
      "Attempt:",
      queueJob.attemptsMade + 1
    );

    try {
      await processRenderJob(job);
    } catch (error) {
      const maxAttempts = Number(
        queueJob.opts.attempts || 1
      );

      const isFinalAttempt =
        queueJob.attemptsMade + 1 >= maxAttempts;

      if (isFinalAttempt) {
        const message =
          error instanceof Error
            ? error.message
            : String(error);

        try {
          await postStatus(job.callbackUrl, {
            renderJobId: job.renderJobId,
            videoId: job.videoId,
            storyId: job.storyId,
            userId: job.userId,
            status: "failed",
            progressPct: 0,
            currentStep: "Render job failed",
            errorMessage: message,
          });
        } catch (callbackError) {
          console.error(
            "Final failure callback could not be delivered:",
            callbackError
          );
        }
      }

      throw error;
    }
  },

  {
    connection: redisConnection,
    concurrency: 1,
  }
);

renderWorker.on("completed", (job) => {
  console.log(
    "BullMQ job completed:",
    job.data.renderJobId
  );
});

renderWorker.on("failed", (job, error) => {
  console.error(
    "BullMQ job attempt failed:",
    job?.data.renderJobId,
    error.message
  );
});

renderWorker.on("error", (error) => {
  console.error("BullMQ worker error:", error);
});

// =====================================================
// HTTP SERVER
// =====================================================

// Health check
app.get("/health", async (_req, res) => {
  try {
    const redisStatus = await redisConnection.ping();

    const counts = await renderQueue.getJobCounts(
      "waiting",
      "active",
      "completed",
      "failed"
    );

    res.json({
      ok: true,
      service: "cartoon-reel-render-worker",
      redis: redisStatus,
      queue: counts,
    });

  } catch (error) {
    res.status(503).json({
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Health check failed",
    });
  }
});

// Submit render job
app.post(
  "/jobs/render",

  express.raw({
    type: "application/json",
    limit: "5mb",
  }),

  async (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({
          error: "Invalid request body",
        });
        return;
      }

      // Verify exact original request body
      const rawBody = req.body.toString("utf8");

      const signature =
        req.headers["x-studio-signature"];

      if (
        typeof signature !== "string" ||
        !verifySignature(rawBody, signature)
      ) {
        res.status(401).json({
          error: "Invalid HMAC signature",
        });
        return;
      }

      const job = JSON.parse(
        rawBody
      ) as RenderJobPayload;

      if (
        !job.renderJobId ||
        !job.videoId ||
        !job.storyId ||
        !job.userId ||
        !job.callbackUrl ||
        !job.story ||
        !Array.isArray(job.scenes) ||
        job.scenes.length === 0
      ) {
        res.status(400).json({
          error: "Missing or invalid render job fields",
        });
        return;
      }

      // Save job in Redis before acknowledging request
      await renderQueue.add(
        "render",
        job,
        {
          jobId: job.renderJobId,
        }
      );

      console.log(
        "Render job added to queue:",
        job.renderJobId
      );

      res.status(202).json({
        accepted: true,
        renderJobId: job.renderJobId,
        message: "Render job saved to Redis queue",
      });

    } catch (error) {
      console.error(
        "Render queue submission failed:",
        error
      );

      res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : "Could not queue render job",
      });
    }
  }
);

// =====================================================
// START SERVER
// =====================================================

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `Render Worker listening on port ${PORT}`
  );

  console.log(
    "BullMQ render queue initialized"
  );
});
