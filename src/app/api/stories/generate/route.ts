import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  generateFullCartoonScript,
  generateStoryIdeas,
  STORY_CATEGORIES,
} from "@/lib/ai/story-engine";

const RequestSchema = z.object({
  mode: z.enum(["ideas", "full_script"]),
  conceptTitle: z.string().optional(),
  conceptLogline: z.string().optional(),
  storyCategory: z.string().default(STORY_CATEGORIES[0]),
  hookStyle: z.string().optional(),
  animationStyle: z.string().default("2D Stylized Cinematic (Spider-Verse Inspired)"),
  targetDurationSec: z.number().int().min(15).max(90).default(35),
  characters: z
    .array(
      z.object({
        name: z.string(),
        role: z.string(),
        appearance: z.string(),
        outfit_colors: z.string(),
        personality: z.string(),
      })
    )
    .default([]),
  rejectionFeedback: z.string().optional(),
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

    const body = RequestSchema.parse(await request.json());

    const [{ data: learningRows }, { data: recentStories }] = await Promise.all([
      supabase
        .from("ai_learning_memory")
        .select("story_category, hook_style, selection_weight, winning_patterns")
        .eq("user_id", user.id)
        .order("selection_weight", { ascending: false })
        .limit(10),
      supabase
        .from("stories")
        .select("title")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(15),
    ]);

    if (body.mode === "ideas") {
      const result = await generateStoryIdeas({
        category: body.storyCategory,
        learningContext: learningRows || [],
        recentTitles: (recentStories || []).map((s) => s.title),
      });

      await supabase.from("generation_costs").insert({
        user_id: user.id,
        provider: "google_gemini",
        operation: "story_ideation",
        units: 1,
        estimated_cost_usd: result.costUsd,
      });

      return NextResponse.json({ ideas: result.ideas, costUsd: result.costUsd });
    }

    const learningSummary =
      learningRows && learningRows.length > 0
        ? learningRows
            .map(
              (r) =>
                `${r.story_category} + ${r.hook_style} (weight ${r.selection_weight}): ${r.winning_patterns}`
            )
            .join(" | ")
        : "No prior published telemetry yet; prioritize high-retention 2.5s visual hooks and emotional clarity.";

    const bundle = await generateFullCartoonScript({
      conceptTitle: body.conceptTitle,
      conceptLogline: body.conceptLogline,
      storyCategory: body.storyCategory,
      hookStyle: body.hookStyle,
      animationStyle: body.animationStyle,
      targetDurationSec: body.targetDurationSec,
      characters: body.characters,
      rejectionFeedback: body.rejectionFeedback,
      learningSummary,
    });

    const { data: story, error: storyError } = await supabase
      .from("stories")
      .insert({
        user_id: user.id,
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
        research_context: { learning_weights_used: learningRows || [] },
        status: "script_ready",
      })
      .select()
      .single();

    if (storyError || !story) {
      throw new Error(storyError?.message || "Failed to insert story record");
    }

    const sceneInserts = bundle.scenes.map((scene) => ({
      story_id: story.id,
      user_id: user.id,
      scene_number: scene.scene_number,
      duration_sec: scene.duration_sec,
      narration_text: scene.narration_text,
      subtitle_text: scene.subtitle_text,
      visual_prompt: scene.visual_prompt,
      camera_movement: scene.camera_movement,
      transition_out: scene.transition_out,
      sound_cue: scene.sound_cue,
      status: "pending",
    }));

    const { data: insertedScenes, error: sceneError } = await supabase
      .from("story_scenes")
      .insert(sceneInserts)
      .select()
      .order("scene_number", { ascending: true });

    if (sceneError) {
      throw new Error(sceneError.message);
    }

    await supabase.from("generation_costs").insert({
      user_id: user.id,
      story_id: story.id,
      provider: "google_gemini",
      operation: "full_script_and_storyboard",
      units: bundle.scenes.length,
      estimated_cost_usd: bundle.estimated_llm_cost_usd,
    });

    return NextResponse.json({
      story,
      scenes: insertedScenes,
      costUsd: bundle.estimated_llm_cost_usd,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Story generation failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
