"use client";

import React, { use, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clapperboard, Loader2, ShieldAlert, XCircle } from "lucide-react";

interface TokenPreview {
  actionType: "APPROVE" | "REJECT";
  status: string;
  expired: boolean;
  alreadyUsed: boolean;
  expiresAt: string;
  story: {
    title: string;
    logline: string;
    story_category: string;
    caption: string;
    hashtags: string[];
    target_audience: string;
    ai_reasoning: string;
  };
  video: {
    video_public_url: string;
    duration_sec: number;
    estimated_cost_usd: number;
  };
}

export default function PublicTokenApprovalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [data, setData] = useState<TokenPreview | null>(null);
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/approvals/token?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error || "Invalid link");
        setData(json);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

  async function handleConfirm() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/approvals/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, feedback }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to process approval token");

      if (json.decision === "approved") {
        setDoneMessage(
          `Reel approved and published to Instagram! Media ID: ${json.mediaId}`
        );
      } else {
        setDoneMessage(
          json.message || "Reel rejected and queued for regeneration."
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#07090f] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#0f1420] border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <Clapperboard className="h-6 w-6 text-cyan-400" />
          <div>
            <h1 className="text-lg font-bold text-white">Single-Use Reel Approval Gate</h1>
            <p className="text-xs text-slate-400">
              Authenticated via cryptographic email token • No login required
            </p>
          </div>
        </div>

        {loading && (
          <div className="py-12 text-center text-sm text-slate-400">
            Verifying cryptographic approval token...
          </div>
        )}

        {error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {doneMessage && (
          <div className="p-5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
            <div className="text-sm font-semibold text-emerald-300">{doneMessage}</div>
            <Link href="/dashboard" className="inline-block text-xs text-cyan-400 hover:underline">
              Open Studio Dashboard →
            </Link>
          </div>
        )}

        {data && !doneMessage && (
          <>
            {(data.expired || data.alreadyUsed) ? (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                This single-use link is no longer active (status: {data.status}, expired:{" "}
                {String(data.expired)}).
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row gap-5">
                  {data.video?.video_public_url && (
                    <video
                      src={data.video.video_public_url}
                      controls
                      playsInline
                      className="w-44 aspect-[9/16] rounded-xl bg-black border border-slate-800 mx-auto sm:mx-0"
                    />
                  )}
                  <div className="space-y-3 flex-1">
                    <span className="px-2.5 py-0.5 rounded-full bg-violet-500/15 text-violet-300 text-[11px]">
                      {data.story?.story_category}
                    </span>
                    <h2 className="text-xl font-bold text-white">{data.story?.title}</h2>
                    <p className="text-xs text-slate-300 leading-relaxed">{data.story?.logline}</p>
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300">
                      <strong>Caption:</strong> {data.story?.caption}
                    </div>
                  </div>
                </div>

                {data.actionType === "REJECT" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Rejection Feedback (Guides AI Script Regeneration)
                    </label>
                    <textarea
                      rows={3}
                      value={feedback}
                      onChange={(e) => setFeedback(e.target.value)}
                      placeholder="Describe what to change (e.g. faster opening hook, warmer lighting, stronger twist)..."
                      className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirm}
                  className={`w-full py-3 rounded-xl font-bold text-sm text-white flex items-center justify-center gap-2 ${
                    data.actionType === "APPROVE"
                      ? "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500"
                      : "bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500"
                  }`}
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : data.actionType === "APPROVE" ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  {data.actionType === "APPROVE"
                    ? "Confirm Approve & Publish to Instagram"
                    : "Confirm Reject & Regenerate Story"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
