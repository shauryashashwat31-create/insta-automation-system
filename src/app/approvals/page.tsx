"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  Loader2,
  MailCheck,
  RefreshCw,
  Save,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";

interface ApprovalItem {
  id: string;
  status: string;
  edited_caption: string | null;
  edited_hashtags: string[] | null;
  email_sent_at: string | null;
  token_expires_at: string;
  stories: {
    title: string;
    logline: string;
    story_category: string;
    caption: string;
    hashtags: string[];
    target_audience: string;
    ai_reasoning: string;
  };
  generated_videos: {
    video_public_url: string;
    duration_sec: number;
    estimated_cost_usd: number;
  };
}

export default function ApprovalsPage() {
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function loadQueue() {
    setLoading(true);
    const supabase = createClient();
    const { data } = await supabase
      .from("approvals")
      .select(
        `
        id, status, edited_caption, edited_hashtags, email_sent_at, token_expires_at,
        stories ( title, logline, story_category, caption, hashtags, target_audience, ai_reasoning ),
        generated_videos ( video_public_url, duration_sec, estimated_cost_usd )
      `
      )
      .order("created_at", { ascending: false });

    const rows = (data as unknown as ApprovalItem[]) || [];
    setItems(rows);
    const capMap: Record<string, string> = {};
    for (const r of rows) {
      capMap[r.id] = r.edited_caption ?? r.stories?.caption ?? "";
    }
    setCaptions(capMap);
    setLoading(false);
  }

  useEffect(() => {
    loadQueue();
  }, []);

  async function handleAction(id: string, action: "edit_caption" | "approve" | "reject") {
    setBusyId(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/approvals/${id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          caption: captions[id],
          feedback: feedbacks[id],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed");

      if (action === "edit_caption") {
        setBanner({ type: "ok", text: "Caption updated." });
      } else if (action === "approve") {
        setBanner({
          type: "ok",
          text: `Approved & published to Instagram! Media ID: ${data.mediaId}`,
        });
      } else {
        setBanner({
          type: "ok",
          text: "Rejected & queued revised story regeneration with your feedback.",
        });
      }
      await loadQueue();
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Approval action failed",
      });
    } finally {
      setBusyId(null);
    }
  }

  const pendingCount = items.filter((i) => i.status === "pending").length;

  return (
    <AppShell pendingApprovalsCount={pendingCount}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-6 w-6 text-emerald-400" />
              Video Approval Centre
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Publishing to Instagram is strictly blocked until you explicitly approve here or via your single-use Resend email link.
            </p>
          </div>
          <button
            onClick={loadQueue}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Queue
          </button>
        </div>

        {banner && (
          <div
            className={`p-4 rounded-xl border text-xs ${
              banner.type === "ok"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                : "bg-rose-500/10 border-rose-500/30 text-rose-300"
            }`}
          >
            {banner.text}
          </div>
        )}

        {loading ? (
          <div className="p-12 text-center text-slate-400 text-sm">Loading approval queue...</div>
        ) : items.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#0f1420] border border-slate-800 text-center text-sm text-slate-400">
            No Reels in the approval queue yet.
          </div>
        ) : (
          <div className="space-y-6">
            {items.map((item) => {
              const isPending = item.status === "pending";
              const tags = (item.edited_hashtags || item.stories?.hashtags || []).join(" ");
              return (
                <div
                  key={item.id}
                  className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-6"
                >
                  {/* 9:16 Video Player */}
                  <div className="lg:col-span-4 flex flex-col items-center">
                    <video
                      src={item.generated_videos?.video_public_url}
                      controls
                      playsInline
                      className="w-full max-w-[270px] aspect-[9/16] rounded-2xl bg-black border border-slate-800"
                    />
                    {item.generated_videos?.video_public_url && (
                      <a
                        href={item.generated_videos.video_public_url}
                        download
                        target="_blank"
                        rel="noreferrer"
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200"
                      >
                        <Download className="h-3.5 w-3.5" /> Download 1080×1920 MP4
                      </a>
                    )}
                  </div>

                  {/* Metadata, Caption Editor & Decision Controls */}
                  <div className="lg:col-span-8 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="px-2.5 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-[11px] text-violet-300">
                          {item.stories?.story_category}
                        </span>
                        <h2 className="text-xl font-bold text-white mt-1.5">
                          {item.stories?.title}
                        </h2>
                      </div>

                      <div className="flex items-center gap-2">
                        {item.email_sent_at && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-[11px] text-cyan-300">
                            <MailCheck className="h-3.5 w-3.5" /> Email Sent
                          </span>
                        )}
                        <span
                          className={`px-3 py-1 rounded-lg text-xs font-bold uppercase ${
                            isPending
                              ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                              : item.status === "approved"
                              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                              : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                          }`}
                        >
                          {item.status}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-slate-400 block mb-1">Target Audience</span>
                        <span className="text-slate-200">{item.stories?.target_audience}</span>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                        <span className="text-slate-400 block mb-1">Estimated Generation Cost</span>
                        <span className="text-emerald-400 font-semibold">
                          ${Number(item.generated_videos?.estimated_cost_usd || 0).toFixed(4)} USD
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-violet-950/30 border border-violet-500/25 text-xs text-slate-200">
                      <strong className="text-violet-300">AI Reasoning:</strong>{" "}
                      {item.stories?.ai_reasoning}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-slate-300">
                          Instagram Caption
                        </label>
                        {isPending && (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleAction(item.id, "edit_caption")}
                            className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:underline"
                          >
                            <Save className="h-3 w-3" /> Save Caption
                          </button>
                        )}
                      </div>
                      <textarea
                        rows={3}
                        disabled={!isPending}
                        value={captions[item.id] ?? ""}
                        onChange={(e) =>
                          setCaptions({ ...captions, [item.id]: e.target.value })
                        }
                        className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white disabled:opacity-70"
                      />
                      <p className="text-xs text-cyan-400 mt-1.5">{tags}</p>
                    </div>

                    {isPending && (
                      <div className="pt-2 space-y-3 border-t border-slate-800">
                        <input
                          type="text"
                          placeholder="Optional rejection feedback (used if you click Reject & Regenerate)"
                          value={feedbacks[item.id] || ""}
                          onChange={(e) =>
                            setFeedbacks({ ...feedbacks, [item.id]: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                        />
                        <div className="flex flex-wrap gap-3">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleAction(item.id, "approve")}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-xs font-bold text-white disabled:opacity-50"
                          >
                            {busyId === item.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4" />
                            )}
                            Approve & Publish to Instagram
                          </button>

                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => handleAction(item.id, "reject")}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-semibold text-rose-200 disabled:opacity-50"
                          >
                            <XCircle className="h-4 w-4" />
                            Reject & Regenerate
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
