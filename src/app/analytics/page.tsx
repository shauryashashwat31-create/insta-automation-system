"use client";

import React, { useEffect, useState } from "react";
import { BarChart3, Brain, Loader2, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";

interface LearningRow {
  id: string;
  story_category: string;
  hook_style: string;
  selection_weight: number;
  sample_count: number;
  avg_engagement_rate: number | null;
  avg_watch_time_ms: number | null;
  avg_shares: number | null;
  winning_patterns: string;
}

interface AnalyticsRow {
  id: string;
  ig_media_id: string;
  snapshot_window: string;
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  avg_watch_time_ms: number | null;
  engagement_rate: number | null;
  fetched_at: string;
}

export default function AnalyticsPage() {
  const [analytics, setAnalytics] = useState<AnalyticsRow[]>([]);
  const [learning, setLearning] = useState<LearningRow[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function loadData() {
    const supabase = createClient();
    const [{ data: aRows }, { data: lRows }] = await Promise.all([
      supabase
        .from("post_analytics")
        .select("*")
        .order("fetched_at", { ascending: false })
        .limit(30),
      supabase
        .from("ai_learning_memory")
        .select("*")
        .order("selection_weight", { ascending: false }),
    ]);
    setAnalytics((aRows as AnalyticsRow[]) || []);
    setLearning((lRows as LearningRow[]) || []);
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleSync() {
    setSyncing(true);
    setMsg(null);
    try {
      const res = await fetch("/api/analytics/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sync failed");
      setMsg(`Synced ${data.syncedCount} post(s) from Meta Graph API and updated AI learning weights.`);
      await loadData();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Analytics sync failed");
    } finally {
      setSyncing(false);
    }
  }

  const totalViews = analytics.reduce((s, r) => s + (r.views ?? 0), 0);
  const totalReach = analytics.reduce((s, r) => s + (r.reach ?? 0), 0);
  const totalShares = analytics.reduce((s, r) => s + (r.shares ?? 0), 0);
  const totalSaves = analytics.reduce((s, r) => s + (r.saves ?? 0), 0);

  return (
    <AppShell>
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <BarChart3 className="h-6 w-6 text-cyan-400" />
              Instagram Performance & Self-Learning Engine
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Real Meta Graph API telemetry only. Metrics unsupported by your account remain blank rather than fabricated.
            </p>
          </div>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 text-xs font-semibold text-white disabled:opacity-50"
          >
            {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Sync Meta Graph Insights
          </button>
        </div>

        {msg && (
          <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-200">
            {msg}
          </div>
        )}

        {/* Top Aggregate Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="text-xs text-slate-400">Recorded Views</div>
            <div className="text-2xl font-bold text-white mt-2">
              {analytics.length > 0 ? totalViews.toLocaleString() : "—"}
            </div>
          </div>
          <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="text-xs text-slate-400">Recorded Reach</div>
            <div className="text-2xl font-bold text-white mt-2">
              {analytics.length > 0 ? totalReach.toLocaleString() : "—"}
            </div>
          </div>
          <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="text-xs text-slate-400">Total Shares</div>
            <div className="text-2xl font-bold text-emerald-400 mt-2">
              {analytics.length > 0 ? totalShares.toLocaleString() : "—"}
            </div>
          </div>
          <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="text-xs text-slate-400">Total Saves</div>
            <div className="text-2xl font-bold text-violet-400 mt-2">
              {analytics.length > 0 ? totalSaves.toLocaleString() : "—"}
            </div>
          </div>
        </div>

        {/* Self-Learning Memory Table */}
        <div className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Brain className="h-5 w-5 text-violet-400" />
            AI Self-Learning Strategy Weights (Used by Next Story Cycle)
          </h2>

          {learning.length === 0 ? (
            <p className="text-xs text-slate-400">
              No post telemetry synced yet. Once Reels are published and synced, category & hook weights update automatically.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 pr-4">Category</th>
                    <th className="py-2.5 pr-4">Hook Style</th>
                    <th className="py-2.5 pr-4">Selection Weight</th>
                    <th className="py-2.5 pr-4">Samples</th>
                    <th className="py-2.5 pr-4">Avg Watch</th>
                    <th className="py-2.5">Learned Pattern</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {learning.map((row) => (
                    <tr key={row.id}>
                      <td className="py-3 pr-4 font-semibold text-white">{row.story_category}</td>
                      <td className="py-3 pr-4 text-cyan-300">{row.hook_style}</td>
                      <td className="py-3 pr-4 font-mono text-emerald-400 font-bold">
                        {Number(row.selection_weight).toFixed(2)}×
                      </td>
                      <td className="py-3 pr-4 text-slate-300">{row.sample_count}</td>
                      <td className="py-3 pr-4 text-slate-300">
                        {row.avg_watch_time_ms != null
                          ? `${(row.avg_watch_time_ms / 1000).toFixed(1)}s`
                          : "—"}
                      </td>
                      <td className="py-3 text-slate-400">{row.winning_patterns}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Post-by-Post Snapshot Table */}
        <div className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-4">
          <h2 className="text-base font-semibold text-white">Reel-by-Reel Insights Log</h2>
          {analytics.length === 0 ? (
            <p className="text-xs text-slate-400">No insight snapshots stored yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-4">IG Media ID</th>
                    <th className="py-2 pr-4">Window</th>
                    <th className="py-2 pr-4">Views</th>
                    <th className="py-2 pr-4">Reach</th>
                    <th className="py-2 pr-4">Likes</th>
                    <th className="py-2 pr-4">Shares</th>
                    <th className="py-2 pr-4">Saves</th>
                    <th className="py-2">Avg Watch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {analytics.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 pr-4 font-mono text-slate-300">{a.ig_media_id}</td>
                      <td className="py-2.5 pr-4 text-cyan-300">{a.snapshot_window}</td>
                      <td className="py-2.5 pr-4">{a.views ?? "—"}</td>
                      <td className="py-2.5 pr-4">{a.reach ?? "—"}</td>
                      <td className="py-2.5 pr-4">{a.likes ?? "—"}</td>
                      <td className="py-2.5 pr-4">{a.shares ?? "—"}</td>
                      <td className="py-2.5 pr-4">{a.saves ?? "—"}</td>
                      <td className="py-2.5">
                        {a.avg_watch_time_ms != null
                          ? `${(a.avg_watch_time_ms / 1000).toFixed(1)}s`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
