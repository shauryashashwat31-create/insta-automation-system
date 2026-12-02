import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { signWorkerPayload } from "@/lib/security/tokens";

const RenderRequestSchema = z.object({
  storyId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { storyId } = RenderRequestSchema.parse(await request.json());

    const [{ data: story }, { data: scenes }] = await Promise.all([
      supabase.from("stories").select("*").eq("id", storyId).eq("user_id", user.id).single(),
      supabase
        .from("story_scenes")
        .select("*")
        .eq("story_id", storyId)
        .eq("user_id", user.id)
        .order("scene_number", { ascending: true }),
    ]);

    if (!story || !scenes || scenes.length === 0) {
      return NextResponse.json(
        { error: "Story and scenes must exist before queueing a render job." },
        { status: 404 }
      );
    }

    const renderJobId = `rnd_${crypto.randomBytes(12).toString("hex")}`;

    const { data: video, error: videoError } = await supabase
      .from("generated_videos")
      .insert({
        story_id: story.id,
        user_id: user.id,
        render_job_id: renderJobId,
        status: "queued",
        progress_pct: 5,
        current_step: "Dispatched to cloud video rendering cluster",
        width: 1080,
        height: 1920,
        fps: 30,
      })
      .select()
      .single();

    if (videoError || !video) {
      throw new Error(videoError?.message || "Failed to create generated_videos record");
    }

    await Promise.all([
      supabase.from("stories").update({ status: "rendering" }).eq("id", story.id),
      supabase.from("scheduled_jobs").insert({
        user_id: user.id,
        job_type: "video_render",
        status: "running",
        started_at: new Date().toISOString(),
        payload: { story_id: story.id, video_id: video.id, render_job_id: renderJobId },
      }),
    ]);

    const workerUrl = process.env.RENDER_WORKER_URL;
    if (!workerUrl) {
      return NextResponse.json(
        {
          error:
            "RENDER_WORKER_URL is not configured. Deploy the /render-worker Docker service and set RENDER_WORKER_URL in Vercel.",
          video,
        },
        { status: 503 }
      );
    }

    const callbackUrl = `${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/render-status`;
    const workerPayload = JSON.stringify({
      renderJobId,
      videoId: video.id,
      storyId: story.id,
      userId: user.id,
      callbackUrl,
      story: {
        title: story.title,
        animation_style: story.animation_style,
        character_bible: story.character_bible,
      },
      scenes,
    });

    const signature = signWorkerPayload(workerPayload);
    const dispatchRes = await fetch(`${workerUrl.replace(/\/$/, "")}/jobs/render`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Studio-Signature": signature,
      },
      body: workerPayload,
    });

    if (!dispatchRes.ok) {
      const errDetail = await dispatchRes.text();
      await supabase
        .from("generated_videos")
        .update({
          status: "failed",
          error_message: `Worker dispatch failed (${dispatchRes.status}): ${errDetail}`,
        })
        .eq("id", video.id);
      return NextResponse.json(
        { error: `External render worker rejected job: ${errDetail}` },
        { status: 502 }
      );
    }

    return NextResponse.json({ video, renderJobId }, { status: 202 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to enqueue video render";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
