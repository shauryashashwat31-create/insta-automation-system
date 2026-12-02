import crypto from "crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { generateFullCartoonScript, STORY_CATEGORIES } from "@/lib/ai/story-engine";
import { signWorkerPayload } from "@/lib/security/tokens";

const DAY_CODES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
  }

  const admin = createAdminClient();
  const now = new Date();
  const currentDay = DAY_CODES[now.getUTCDay()];
  const currentHour = now.getUTCHours();

  const { data: schedules } = await admin
    .from("automation_settings")
    .select("*")
    .eq("enabled", true);

  let triggered = 0;

  for (const sched of schedules || []) {
    const days: string[] = sched.schedule_days || ["MON", "WED", "FRI"];
    if (!days.includes(currentDay) || sched.schedule_hour_utc !== currentHour) {
      continue;
    }

    // Prevent duplicate runs within the same hour
    if (
      sched.last_triggered_at &&
      now.getTime() - new Date(sched.last_triggered_at).getTime() < 50 * 60 * 1000
    ) {
      continue;
    }

    const { data: learningRows } = await admin
      .from("ai_learning_memory")
      .select("*")
      .eq("user_id", sched.user_id)
      .order("selection_weight", { ascending: false });

    const topCategory =
      learningRows && learningRows.length > 0
        ? learningRows[0].story_category
        : STORY_CATEGORIES[triggered % STORY_CATEGORIES.length];
    const topHook =
      learningRows && learningRows.length > 0 ? learningRows[0].hook_style : undefined;

    const learningSummary =
      learningRows && learningRows.length > 0
        ? learningRows
            .map((r) => `${r.story_category} (weight ${r.selection_weight}): ${r.winning_patterns}`)
            .join(" | ")
        : "Initial autonomous cycle.";

    const bundle = await generateFullCartoonScript({
      storyCategory: topCategory,
      hookStyle: topHook,
      animationStyle: sched.default_animation_style,
      targetDurationSec: sched.default_duration_sec,
      characters: [],
      learningSummary,
    });

    const { data: story } = await admin
      .from("stories")
      .insert({
        user_id: sched.user_id,
        title: bundle.title,
        logline: bundle.logline,
        story_category: bundle.story_category,
        hook_style: bundle.hook_style,
        animation_style: bundle.animation_style,
        target_duration_sec: bundle.target_duration_sec,
        character_bible: bundle.character_bible,
        full_script: bundle.full_script,
        caption: bundle.caption,
        hashtags: bundle.hashtags,
        target_audience: bundle.target_audience,
        ai_reasoning: bundle.ai_reasoning,
        status: "rendering",
      })
      .select()
      .single();

    if (!story) continue;

    const { data: scenes } = await admin
      .from("story_scenes")
      .insert(
        bundle.scenes.map((s) => ({
          story_id: story.id,
          user_id: sched.user_id,
          scene_number: s.scene_number,
          duration_sec: s.duration_sec,
          narration_text: s.narration_text,
          subtitle_text: s.subtitle_text,
          visual_prompt: s.visual_prompt,
          camera_movement: s.camera_movement,
          transition_out: s.transition_out,
          sound_cue: s.sound_cue,
          status: "pending",
        }))
      )
      .select();

    const renderJobId = `rnd_${crypto.randomBytes(12).toString("hex")}`;
    const { data: video } = await admin
      .from("generated_videos")
      .insert({
        story_id: story.id,
        user_id: sched.user_id,
        render_job_id: renderJobId,
        status: "queued",
        progress_pct: 5,
        current_step: "Queued by weekly autonomous scheduler",
      })
      .select()
      .single();

    await admin.from("scheduled_jobs").insert({
      user_id: sched.user_id,
      job_type: "weekly_pipeline",
      status: "running",
      started_at: now.toISOString(),
      payload: { story_id: story.id, video_id: video?.id, render_job_id: renderJobId },
    });

    if (video && process.env.RENDER_WORKER_URL) {
      const workerPayload = JSON.stringify({
        renderJobId,
        videoId: video.id,
        storyId: story.id,
        userId: sched.user_id,
        callbackUrl: `${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/render-status`,
        story: {
          title: story.title,
          animation_style: story.animation_style,
          character_bible: story.character_bible,
        },
        scenes: scenes || [],
      });
      await fetch(`${process.env.RENDER_WORKER_URL.replace(/\/$/, "")}/jobs/render`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Signature": signWorkerPayload(workerPayload),
        },
        body: workerPayload,
      }).catch(() => null);
    }

    await admin
      .from("automation_settings")
      .update({ last_triggered_at: now.toISOString() })
      .eq("id", sched.id);

    triggered += 1;
  }

  return NextResponse.json({ ok: true, triggered });
}
