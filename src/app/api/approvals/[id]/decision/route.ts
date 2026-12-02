import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/security/tokens";
import { publishReelToInstagram } from "@/lib/instagram/graph-api";
import { generateFullCartoonScript } from "@/lib/ai/story-engine";

const BodySchema = z.object({
  action: z.enum(["edit_caption", "approve", "reject"]),
  caption: z.string().optional(),
  hashtags: z.array(z.string()).optional(),
  feedback: z.string().optional(),
});

export async function POST(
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

    const body = BodySchema.parse(await request.json());

    const { data: approval } = await supabase
      .from("approvals")
      .select("*, stories(*), generated_videos(*)")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (!approval) {
      return NextResponse.json({ error: "Approval item not found" }, { status: 404 });
    }

    if (body.action === "edit_caption") {
      const { data: updated, error } = await supabase
        .from("approvals")
        .update({
          ...(body.caption !== undefined ? { edited_caption: body.caption } : {}),
          ...(body.hashtags !== undefined ? { edited_hashtags: body.hashtags } : {}),
        })
        .eq("id", id)
        .eq("user_id", user.id)
        .select()
        .single();

      if (error) throw new Error(error.message);
      return NextResponse.json({ approval: updated });
    }

    if (approval.status !== "pending") {
      return NextResponse.json(
        { error: `Cannot decide on an approval in '${approval.status}' state.` },
        { status: 409 }
      );
    }

    const admin = createAdminClient();
    const nowIso = new Date().toISOString();

    if (body.action === "reject") {
      await admin
        .from("approvals")
        .update({
          status: "rejected",
          token_used_at: nowIso,
          decided_at: nowIso,
          rejection_feedback: body.feedback || "Rejected in Approval Centre",
        })
        .eq("id", id);

      const oldStory = approval.stories;
      await admin.from("stories").update({ status: "rejected" }).eq("id", oldStory.id);

      const regenerated = await generateFullCartoonScript({
        conceptTitle: `${oldStory.title} (V2)`,
        conceptLogline: oldStory.logline,
        storyCategory: oldStory.story_category,
        hookStyle: oldStory.hook_style,
        animationStyle: oldStory.animation_style,
        targetDurationSec: oldStory.target_duration_sec,
        characters: oldStory.character_bible || [],
        rejectionFeedback: body.feedback || "Strengthen visual hook and pacing.",
        learningSummary: "Regenerated after creator review in Approval Centre.",
      });

      const { data: newStory } = await admin
        .from("stories")
        .insert({
          user_id: user.id,
          title: regenerated.title,
          logline: regenerated.logline,
          story_category: regenerated.story_category,
          hook_style: regenerated.hook_style,
          animation_style: regenerated.animation_style,
          target_duration_sec: regenerated.target_duration_sec,
          character_bible: regenerated.character_bible,
          full_script: regenerated.full_script,
          caption: regenerated.caption,
          hashtags: regenerated.hashtags,
          target_audience: regenerated.target_audience,
          ai_reasoning: regenerated.ai_reasoning,
          regenerated_from_story_id: oldStory.id,
          status: "script_ready",
        })
        .select()
        .single();

      if (newStory) {
        await admin.from("story_scenes").insert(
          regenerated.scenes.map((s) => ({
            story_id: newStory.id,
            user_id: user.id,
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
        );
      }

      return NextResponse.json({ status: "rejected", newStoryId: newStory?.id });
    }

    // Approve & Publish via Official Meta Graph API
    const { data: account } = await admin
      .from("connected_accounts")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "connected")
      .single();

    if (!account) {
      return NextResponse.json(
        {
          error:
            "Instagram Business account is not connected. Go to Settings to connect via Meta OAuth.",
        },
        { status: 412 }
      );
    }

    const { data: locked } = await admin
      .from("approvals")
      .update({
        status: "approved",
        token_used_at: nowIso,
        decided_at: nowIso,
        ...(body.caption !== undefined ? { edited_caption: body.caption } : {}),
        ...(body.hashtags !== undefined ? { edited_hashtags: body.hashtags } : {}),
      })
      .eq("id", id)
      .eq("status", "pending")
      .select()
      .single();

    if (!locked) {
      return NextResponse.json({ error: "Approval already processed." }, { status: 409 });
    }

    const story = approval.stories;
    const video = approval.generated_videos;
    const finalCaptionText = body.caption ?? approval.edited_caption ?? story.caption;
    const finalTags = (body.hashtags ?? approval.edited_hashtags ?? story.hashtags ?? [])
      .map((h: string) => (h.startsWith("#") ? h : `#${h}`))
      .join(" ");
    const captionPublished = `${finalCaptionText}

${finalTags}`.trim();

    const idempotencyKey = `ig_pub_${approval.id}`;
    const { data: pubRow, error: pubErr } = await admin
      .from("published_posts")
      .insert({
        user_id: user.id,
        account_id: account.id,
        approval_id: approval.id,
        story_id: story.id,
        video_id: video.id,
        idempotency_key: idempotencyKey,
        caption_published: captionPublished,
        status: "creating_container",
      })
      .select()
      .single();

    if (pubErr || !pubRow) {
      return NextResponse.json({ error: "Duplicate publish blocked." }, { status: 409 });
    }

    try {
      const accessToken = decryptSecret(account.access_token_encrypted);
      const published = await publishReelToInstagram({
        igUserId: account.ig_user_id,
        accessToken,
        videoUrl: video.video_public_url,
        caption: captionPublished,
        coverUrl: video.thumbnail_public_url,
        onContainerCreated: async (containerId) => {
          await admin
            .from("published_posts")
            .update({ ig_container_id: containerId, status: "processing_container" })
            .eq("id", pubRow.id);
        },
      });

      await Promise.all([
        admin
          .from("published_posts")
          .update({
            ig_container_id: published.containerId,
            ig_media_id: published.mediaId,
            permalink: published.permalink,
            status: "published",
            published_at: new Date().toISOString(),
          })
          .eq("id", pubRow.id),
        admin.from("stories").update({ status: "published" }).eq("id", story.id),
      ]);

      return NextResponse.json({
        status: "published",
        mediaId: published.mediaId,
        permalink: published.permalink,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Meta Graph API publish failed";
      await admin
        .from("published_posts")
        .update({ status: "failed", error_message: errMsg })
        .eq("id", pubRow.id);
      return NextResponse.json({ error: errMsg }, { status: 502 });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Approval action failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
