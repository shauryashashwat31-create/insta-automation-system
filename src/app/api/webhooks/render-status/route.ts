import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/server";
import { generateSingleUseToken, verifyWorkerSignature } from "@/lib/security/tokens";
import { evaluateReelQuality } from "@/lib/ai/quality-control";
import { sendApprovalReadyEmail } from "@/lib/email/resend";

const WebhookPayloadSchema = z.object({
  renderJobId: z.string(),
  videoId: z.string().uuid(),
  storyId: z.string().uuid(),
  userId: z.string().uuid(),
  status: z.enum([
    "generating_scenes",
    "generating_voiceover",
    "rendering_ffmpeg",
    "quality_control",
    "ready",
    "failed",
  ]),
  progressPct: z.number().int().min(0).max(100),
  currentStep: z.string(),
  videoStoragePath: z.string().optional(),
  videoPublicUrl: z.string().url().optional(),
  thumbnailPublicUrl: z.string().url().optional(),
  subtitleSrt: z.string().optional(),
  durationSec: z.number().optional(),
  width: z.number().int().default(1080),
  height: z.number().int().default(1920),
  fps: z.number().int().default(30),
  costBreakdown: z
    .array(
      z.object({
        provider: z.string(),
        operation: z.string(),
        units: z.number(),
        estimatedCostUsd: z.number(),
      })
    )
    .optional(),
  errorMessage: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-studio-signature");

    if (!verifyWorkerSignature(rawBody, signature)) {
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
    }

    const payload = WebhookPayloadSchema.parse(JSON.parse(rawBody));
    const admin = createAdminClient();

    const totalCost = (payload.costBreakdown || []).reduce(
      (sum, item) => sum + item.estimatedCostUsd,
      0
    );

    if (payload.status !== "ready") {
      await admin
        .from("generated_videos")
        .update({
          status: payload.status,
          progress_pct: payload.progressPct,
          current_step: payload.currentStep,
          error_message: payload.errorMessage || null,
          ...(totalCost > 0 ? { estimated_cost_usd: totalCost } : {}),
        })
        .eq("id", payload.videoId);

      if (payload.status === "failed") {
        await admin
          .from("scheduled_jobs")
          .update({
            status: "failed",
            error_message: payload.errorMessage || "Render worker failure",
            completed_at: new Date().toISOString(),
          })
          .contains("payload", { render_job_id: payload.renderJobId });
      }

      return NextResponse.json({ ok: true });
    }

    // Fetch story, scenes, and user profile for QC + Email Approval
    const [{ data: story }, { data: scenes }, { data: profile }] = await Promise.all([
      admin.from("stories").select("*").eq("id", payload.storyId).single(),
      admin
        .from("story_scenes")
        .select("*")
        .eq("story_id", payload.storyId)
        .order("scene_number", { ascending: true }),
      admin.from("profiles").select("*").eq("id", payload.userId).single(),
    ]);

    if (!story || !scenes) {
      return NextResponse.json({ error: "Associated story not found" }, { status: 404 });
    }

    const qcResult = evaluateReelQuality({
      videoPublicUrl: payload.videoPublicUrl || null,
      width: payload.width,
      height: payload.height,
      fps: payload.fps,
      durationSec: payload.durationSec || story.target_duration_sec,
      subtitleSrt: payload.subtitleSrt || null,
      scenesCount: scenes.length,
      completedScenesCount: scenes.length,
      openingHookText: scenes[0]?.narration_text || "",
    });

    await admin
      .from("generated_videos")
      .update({
        status: qcResult.passed ? "ready" : "failed",
        progress_pct: 100,
        current_step: qcResult.passed
          ? "QC passed — awaiting human approval"
          : "Blocked by automated Quality Control",
        video_storage_path: payload.videoStoragePath || null,
        video_public_url: payload.videoPublicUrl || null,
        thumbnail_public_url: payload.thumbnailPublicUrl || null,
        subtitle_srt: payload.subtitleSrt || null,
        duration_sec: payload.durationSec || story.target_duration_sec,
        width: payload.width,
        height: payload.height,
        fps: payload.fps,
        qc_passed: qcResult.passed,
        qc_report: qcResult,
        estimated_cost_usd: totalCost,
        error_message: qcResult.passed ? null : "Failed automated QC gate",
      })
      .eq("id", payload.videoId);

    if (payload.costBreakdown && payload.costBreakdown.length > 0) {
      await admin.from("generation_costs").insert(
        payload.costBreakdown.map((c) => ({
          user_id: payload.userId,
          story_id: payload.storyId,
          video_id: payload.videoId,
          provider: c.provider,
          operation: c.operation,
          units: c.units,
          estimated_cost_usd: c.estimatedCostUsd,
        }))
      );
    }

    if (!qcResult.passed) {
      return NextResponse.json({ ok: true, qcPassed: false, qcResult });
    }

    // Generate cryptographically secure, single-use, 48-hour expiring tokens
    const approveTok = generateSingleUseToken();
    const rejectTok = generateSingleUseToken();
    const expiresAtIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

    const { data: approval, error: approvalErr } = await admin
      .from("approvals")
      .insert({
        user_id: payload.userId,
        story_id: payload.storyId,
        video_id: payload.videoId,
        status: "pending",
        approve_token_hash: approveTok.tokenHash,
        reject_token_hash: rejectTok.tokenHash,
        token_expires_at: expiresAtIso,
      })
      .select()
      .single();

    if (approvalErr || !approval) {
      throw new Error(approvalErr?.message || "Failed to create approval queue record");
    }

    await admin
      .from("stories")
      .update({ status: "ready_for_approval" })
      .eq("id", payload.storyId);

    await admin
      .from("scheduled_jobs")
      .update({ status: "completed", completed_at: new Date().toISOString() })
      .contains("payload", { render_job_id: payload.renderJobId });

    const recipientEmail = profile?.notification_email || profile?.email;
    if (recipientEmail && payload.videoPublicUrl) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
      const approveUrl = `${appUrl}/approve/${approveTok.rawToken}`;
      const rejectUrl = `${appUrl}/approve/${rejectTok.rawToken}`;

      const emailRes = await sendApprovalReadyEmail({
        recipientEmail,
        storyTitle: story.title,
        shortDescription: story.logline,
        storyCategory: story.story_category,
        caption: story.caption,
        hashtags: story.hashtags || [],
        targetAudience: story.target_audience,
        aiReasoning: story.ai_reasoning,
        estimatedCostUsd: totalCost,
        videoPreviewUrl: payload.videoPublicUrl,
        thumbnailUrl: payload.thumbnailPublicUrl,
        approveUrl,
        rejectUrl,
        expiresAtIso,
      });

      if (emailRes.messageId) {
        await admin
          .from("approvals")
          .update({
            email_sent_at: new Date().toISOString(),
            resend_message_id: emailRes.messageId,
          })
          .eq("id", approval.id);
      }
    }

    return NextResponse.json({ ok: true, qcPassed: true, approvalId: approval.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Render status webhook error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
