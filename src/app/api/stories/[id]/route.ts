import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const UpdateStorySchema = z.object({
  title: z.string().min(2).optional(),
  full_script: z.string().min(10).optional(),
  caption: z.string().min(2).optional(),
  hashtags: z.array(z.string()).optional(),
  scenes: z
    .array(
      z.object({
        id: z.string().uuid(),
        duration_sec: z.number().min(2).max(15),
        narration_text: z.string().min(1),
        subtitle_text: z.string().min(1),
        visual_prompt: z.string().min(5),
        camera_movement: z.string(),
        transition_out: z.string(),
      })
    )
    .optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = UpdateStorySchema.parse(await request.json());

    const { data: story, error } = await supabase
      .from("stories")
      .update({
        ...(body.title ? { title: body.title } : {}),
        ...(body.full_script ? { full_script: body.full_script } : {}),
        ...(body.caption ? { caption: body.caption } : {}),
        ...(body.hashtags ? { hashtags: body.hashtags } : {}),
      })
      .eq("id", id)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !story) {
      return NextResponse.json({ error: error?.message || "Story not found" }, { status: 404 });
    }

    if (body.scenes) {
      for (const scene of body.scenes) {
        await supabase
          .from("story_scenes")
          .update({
            duration_sec: scene.duration_sec,
            narration_text: scene.narration_text,
            subtitle_text: scene.subtitle_text,
            visual_prompt: scene.visual_prompt,
            camera_movement: scene.camera_movement,
            transition_out: scene.transition_out,
          })
          .eq("id", scene.id)
          .eq("story_id", id)
          .eq("user_id", user.id);
      }
    }

    return NextResponse.json({ story });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update story";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
