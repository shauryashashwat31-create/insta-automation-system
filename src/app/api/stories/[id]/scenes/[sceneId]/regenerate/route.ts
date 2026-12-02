import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { regenerateSingleScene } from "@/lib/ai/story-engine";

const BodySchema = z.object({
  directorNote: z.string().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; sceneId: string }> }
) {
  try {
    const { id, sceneId } = await context.params;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = BodySchema.parse(await request.json().catch(() => ({})));

    const [{ data: story }, { data: scene }] = await Promise.all([
      supabase.from("stories").select("*").eq("id", id).eq("user_id", user.id).single(),
      supabase
        .from("story_scenes")
        .select("*")
        .eq("id", sceneId)
        .eq("story_id", id)
        .eq("user_id", user.id)
        .single(),
    ]);

    if (!story || !scene) {
      return NextResponse.json({ error: "Story or scene not found" }, { status: 404 });
    }

    const { scene: regenerated, costUsd } = await regenerateSingleScene({
      storyTitle: story.title,
      animationStyle: story.animation_style,
      characterBible: story.character_bible || [],
      scene,
      directorNote: body.directorNote,
    });

    const { data: updatedScene, error } = await supabase
      .from("story_scenes")
      .update({
        narration_text: regenerated.narration_text,
        subtitle_text: regenerated.subtitle_text,
        visual_prompt: regenerated.visual_prompt,
        camera_movement: regenerated.camera_movement,
        transition_out: regenerated.transition_out,
        sound_cue: regenerated.sound_cue,
        status: "pending",
      })
      .eq("id", sceneId)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error) {
      throw new Error(error.message);
    }

    await supabase.from("generation_costs").insert({
      user_id: user.id,
      story_id: story.id,
      provider: "google_gemini",
      operation: `regenerate_scene_${scene.scene_number}`,
      units: 1,
      estimated_cost_usd: costUsd,
    });

    return NextResponse.json({ scene: updatedScene, costUsd });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Scene regeneration failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
