import { Resend } from "resend";

export interface ApprovalEmailPayload {
  recipientEmail: string;
  storyTitle: string;
  shortDescription: string;
  storyCategory: string;
  caption: string;
  hashtags: string[];
  targetAudience: string;
  aiReasoning: string;
  estimatedCostUsd: number;
  videoPreviewUrl: string;
  thumbnailUrl?: string | null;
  approveUrl: string;
  rejectUrl: string;
  expiresAtIso: string;
}

export async function sendApprovalReadyEmail(
  payload: ApprovalEmailPayload
): Promise<{ messageId: string | null; skipped: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      messageId: null,
      skipped: true,
      error: "RESEND_API_KEY not set; approval queued in dashboard.",
    };
  }

  const resend = new Resend(apiKey);
  const fromEmail =
    process.env.RESEND_FROM_EMAIL || "AI Reel Studio <onboarding@resend.dev>";

  const hashtagText = payload.hashtags
    .map((h) => (h.startsWith("#") ? h : `#${h}`))
    .join(" ");

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Your New Instagram Reel Is Ready for Approval</title>
</head>
<body style="margin:0;padding:0;background-color:#07090F;color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#07090F;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#0F1420;border:1px solid #1E293B;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px;background:linear-gradient(135deg,#1E1B4B,#0F172A);border-bottom:1px solid #1E293B;">
              <div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#38BDF8;font-weight:700;">
                AI CARTOON REEL STUDIO • QUALITY CONTROL PASSED
              </div>
              <h1 style="margin:8px 0 0;font-size:22px;color:#FFFFFF;">
                Your New Instagram Reel Is Ready for Approval
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <h2 style="margin:0 0 8px;font-size:19px;color:#F8FAFC;">${escapeHtml(payload.storyTitle)}</h2>
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#94A3B8;">
                ${escapeHtml(payload.shortDescription)}
              </p>

              <div style="margin:20px 0;padding:16px;background-color:#090D16;border:1px solid #1E293B;border-radius:12px;text-align:center;">
                ${
                  payload.thumbnailUrl
                    ? `<img src="${payload.thumbnailUrl}" alt="Reel Preview" style="max-width:240px;border-radius:10px;border:1px solid #334155;margin-bottom:14px;" /><br/>`
                    : ""
                }
                <a href="${payload.videoPreviewUrl}" style="display:inline-block;padding:12px 22px;background-color:#1E293B;color:#38BDF8;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">
                  ▶ Watch Rendered 1080×1920 MP4 Preview
                </a>
              </div>

              <table width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border-collapse:collapse;">
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #1E293B;color:#94A3B8;font-size:13px;width:150px;">Category</td>
                  <td style="padding:10px 0;border-bottom:1px solid #1E293B;color:#F1F5F9;font-size:13px;font-weight:600;">${escapeHtml(payload.storyCategory)}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #1E293B;color:#94A3B8;font-size:13px;">Target Audience</td>
                  <td style="padding:10px 0;border-bottom:1px solid #1E293B;color:#F1F5F9;font-size:13px;">${escapeHtml(payload.targetAudience)}</td>
                </tr>
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #1E293B;color:#94A3B8;font-size:13px;">Generation Cost</td>
                  <td style="padding:10px 0;border-bottom:1px solid #1E293B;color:#34D399;font-size:13px;font-weight:600;">$${payload.estimatedCostUsd.toFixed(4)} USD</td>
                </tr>
              </table>

              <div style="margin:18px 0;padding:16px;background-color:#131B2E;border-left:3px solid #8B5CF6;border-radius:8px;">
                <div style="font-size:12px;font-weight:700;color:#C4B5FD;text-transform:uppercase;margin-bottom:6px;">
                  Why AI Selected This Story
                </div>
                <div style="font-size:13px;line-height:1.55;color:#CBD5E1;">
                  ${escapeHtml(payload.aiReasoning)}
                </div>
              </div>

              <div style="margin:18px 0;padding:16px;background-color:#090D16;border:1px solid #1E293B;border-radius:8px;">
                <div style="font-size:12px;font-weight:700;color:#94A3B8;text-transform:uppercase;margin-bottom:6px;">
                  Proposed Instagram Caption & Hashtags
                </div>
                <p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#F8FAFC;">${escapeHtml(payload.caption)}</p>
                <p style="margin:0;font-size:13px;color:#38BDF8;">${escapeHtml(hashtagText)}</p>
              </div>

              <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px;">
                <tr>
                  <td align="center" style="padding-bottom:12px;">
                    <a href="${payload.approveUrl}" style="display:inline-block;width:85%;padding:15px 24px;background:linear-gradient(135deg,#10B981,#059669);color:#FFFFFF;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;letter-spacing:0.4px;">
                      ✓ APPROVE &amp; PUBLISH TO INSTAGRAM
                    </a>
                  </td>
                </tr>
                <tr>
                  <td align="center">
                    <a href="${payload.rejectUrl}" style="display:inline-block;width:85%;padding:13px 24px;background-color:#1E1B2E;border:1px solid #F43F5E;color:#FDA4AF;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;">
                      ✕ REJECT &amp; REGENERATE WITH FEEDBACK
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:22px 0 0;font-size:12px;line-height:1.5;color:#64748B;text-align:center;">
                Security Notice: Publishing is strictly blocked until explicit approval is received.
                These single-use links expire automatically at ${escapeHtml(payload.expiresAtIso)}.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const { data, error } = await resend.emails.send({
    from: fromEmail,
    to: [payload.recipientEmail],
    subject: "Your New Instagram Reel Is Ready for Approval",
    html,
  });

  if (error) {
    return { messageId: null, skipped: false, error: error.message };
  }

  return { messageId: data?.id ?? null, skipped: false };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
