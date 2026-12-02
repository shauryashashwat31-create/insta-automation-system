import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import { decryptSecret, hashToken } from "@/lib/security/tokens";
import { publishReelToInstagram } from "@/lib/instagram/graph-api";
import { generateFullCartoonScript } from "@/lib/ai/story-engine";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawToken = searchParams.get("token");
  if (!rawToken) {
    return NextResponse.json({ error: "Missing approval token" }, { status: 400 });
  }

  const tokenHash = hashToken(rawToken);
  const admin = createAdminClient();

  const { data: approval } = await admin
    .from("approvals")
    .select(
      `
      *,
      stories ( id, title, logline, story_category, caption, hashtags, target_audience, ai_reasoning ),
      generated_videos ( id, video_public_url, thumbnail_public_url, duration_sec, estimated_cost_usd )
    `
    )
    .or(`approve_token_hash.eq.${tokenHash},reject_token_hash.eq.${tokenHash}`)
    .single();

  if (!approval) {
    return NextResponse.json({ error: "Invalid or unknown approval token." }, { status: 404 });
  }

  const actionType = approval.approve_token_hash === tokenHash ? "APPROVE" : "REJECT";
  const expired = new Date(approval.token_expires_at).getTime() < Date.now();
  const alreadyUsed = Boolean(approval.token_used_at) || approval.status !== "pending";

  return NextResponse.json({
    approvalId: approval.id,
    actionType,
    status: approval.status,
    expired,
    alreadyUsed,
    expiresAt: approval.token_expires_at,
    story: approval.stories,
    video: approval.generated_videos,
  });
}

const DecisionBodySchema = z.object({
  token: z.string().min(10),
  feedback: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const { token, feedback } = DecisionBodySchema.parse(await request.json());
    const tokenHash = hashToken(token);
    const admin = createAdminClient();

    const { data: approval } = await admin
      .from("approvals")
      .select("*, stories(*), generated_videos(*)")
      .or(`approve_token_hash.eq.${tokenHash},reject_token_hash.eq.${tokenHash}`)
      .single();

    if (!approval) {
      return NextResponse.json({ error: "Invalid approval token." }, { status: 404 });
    }

    if (approval.token_used_at || approval.status !== "pending") {
      return NextResponse.json(
        { error: `This approval link has already been used (status: ${approval.status}).` },
        { status: 409 }
      );
    }

    if (new Date(approval.token_expires_at).getTime() < Date.now()) {
      await admin.from("approvals").update({ status: "expired" }).eq("id", approval.id);
      return NextResponse.json(
        { error: "This approval link has expired. Open the dashboard to review." },
        { status: 410 }
      );
    }

    const isApprove = approval.approve_token_hash === tokenHash;
    const nowIso = new Date().toISOString();

    if (!isApprove) {
      // Atomic single-use lock on rejection
      const { data: locked } = await admin
        .from("approvals")
        .update({
          status: "rejected",
          token_used_at: nowIso,
          decided_at: nowIso,
          rejection_feedback: feedback || "Rejected via email approval link",
        })
        .eq("id", approval.id)
        .eq("status", "pending")
        .select()
        .single();

      if (!locked) {
        return NextResponse.json({ error: "Approval state already updated." }, { status: 409 });
      }

      const oldStory = approval.stories;
      await admin.from("stories").update({ status: "rejected" }).eq("id", oldStory.id);

      // Trigger regenerated story with creator feedback
      const regenerated = await generateFullCartoonScript({
        conceptTitle: `${oldStory.title} (Revised)`,
        conceptLogline: oldStory.logline,
        storyCategory: oldStory.story_category,
        hookStyle: oldStory.hook_style,
        animationStyle: oldStory.animation_style,
        targetDurationSec: oldStory.target_duration_sec,
        characters: oldStory.character_bible || [],
        rejectionFeedback: feedback || "Improve pacing, visual hook, and emotional punch.",
        learningSummary: "Regenerated directly from human approval rejection feedback.",
      });

      const { data: newStory } = await admin
        .from("stories")
        .insert({
          user_id: approval.user_id,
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
            user_id: approval.user_id,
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

      return NextResponse.json({
        decision: "rejected",
        message: "Reel rejected and a revised story script has been generated in your Studio.",
        newStoryId: newStory?.id,
      });
    }

    // APPROVE & PUBLISH TO INSTAGRAM
    const { data: account } = await admin
      .from("connected_accounts")
      .select("*")
      .eq("user_id", approval.user_id)
      .eq("status", "connected")
      .single();

    if (!account) {
      return NextResponse.json(
        {
          error:
            "No connected Instagram Business Account found. Connect your account in /settings before publishing.",
        },
        { status: 412 }
      );
    }

    // Atomic single-use lock
    const { data: lockedApprove } = await admin
      .from("approvals")
      .update({
        status: "approved",
        token_used_at: nowIso,
        decided_at: nowIso,
      })
      .eq("id", approval.id)
      .eq("status", "pending")
      .select()
      .single();

    if (!lockedApprove) {
      return NextResponse.json({ error: "This Reel was already approved." }, { status: 409 });
    }

    const story = approval.stories;
    const video = approval.generated_videos;
    const hashtags = (approval.edited_hashtags || story.hashtags || [])
      .map((h: string) => (h.startsWith("#") ? h : `#${h}`))
      .join(" ");
    const fullCaption = `${approval.edited_caption || story.caption}

${hashtags}`.trim();

    const idempotencyKey = `ig_pub_${approval.id}`;
    const { data: pubRow, error: pubErr } = await admin
      .from("published_posts")
      .insert({
        user_id: approval.user_id,
        account_id: account.id,
        approval_id: approval.id,
        story_id: story.id,
        video_id: video.id,
        idempotency_key: idempotencyKey,
        caption_published: fullCaption,
        status: "creating_container",
      })
      .select()
      .single();

    if (pubErr || !pubRow) {
      return NextResponse.json(
        { error: "Duplicate publish prevented: post record already exists." },
        { status: 409 }
      );
    }

    try {
      const accessToken = decryptSecret(account.access_token_encrypted);
      const published = await publishReelToInstagram({
        igUserId: account.ig_user_id,
        accessToken,
        videoUrl: video.video_public_url,
        caption: fullCaption,
        coverUrl: video.thumbnail_public_url,
        onContainerCreated: async (containerId) => {
          await admin
            .from("published_posts")
            .update({ ig_container_id: containerId, status: "processing_container" })
            .eq("id", pubRow.id);
        },
      });

      const publishedAt = new Date().toISOString();
      await Promise.all([
        admin
          .from("published_posts")
          .update({
            ig_container_id: published.containerId,
            ig_media_id: published.mediaId,
            permalink: published.permalink,
            status: "published",
            published_at: publishedAt,
          })
          .eq("id", pubRow.id),
        admin.from("stories").update({ status: "published" }).eq("id", story.id),
      ]);

      return NextResponse.json({
        decision: "approved",
        mediaId: published.mediaId,
        permalink: published.permalink,
      });
    } catch (publishErr) {
      const errMsg = publishErr instanceof Error ? publishErr.message : "Meta Graph API error";
      await admin
        .from("published_posts")
        .update({ status: "failed", error_message: errMsg })
        .eq("id", pubRow.id);

      return NextResponse.json({ error: errMsg }, { status: 502 });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Token approval error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
