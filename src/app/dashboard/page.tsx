import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  DollarSign,
  Film,
  Instagram,
  Send,
  Sparkles,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [
    { data: account },
    { data: stories },
    { data: videos },
    { data: pendingApprovals },
    { data: publishedPosts },
    { data: costs },
    { data: automation },
  ] = await Promise.all([
    supabase
      .from("connected_accounts")
      .select("username, status, followers_count")
      .eq("user_id", user.id)
      .eq("status", "connected")
      .maybeSingle(),
    supabase
      .from("stories")
      .select("id, title, story_category, status, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("generated_videos")
      .select("id, status, progress_pct, current_step, stories(title)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(4),
    supabase
      .from("approvals")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "pending"),
    supabase
      .from("published_posts")
      .select("id, ig_media_id, permalink, published_at, stories(title)")
      .eq("user_id", user.id)
      .eq("status", "published")
      .order("published_at", { ascending: false })
      .limit(5),
    supabase.from("generation_costs").select("estimated_cost_usd").eq("user_id", user.id),
    supabase.from("automation_settings").select("*").eq("user_id", user.id).maybeSingle(),
  ]);

  const totalSpendUsd = (costs || []).reduce(
    (sum, row) => sum + Number(row.estimated_cost_usd || 0),
    0
  );
  const pendingCount = pendingApprovals?.length || 0;

  return (
    <AppShell userEmail={user.email} pendingApprovalsCount={pendingCount}>
      <div className="space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Production Command Center
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Autonomous AI cartoon storytelling, cloud FFmpeg rendering & human-gated Instagram publishing.
            </p>
          </div>
          <Link
            href="/create"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-sm font-semibold text-white shadow-lg shadow-violet-600/20"
          >
            <Sparkles className="h-4 w-4" />
            New Cartoon Reel
          </Link>
        </div>

        {/* Instagram Connection Banner if not connected */}
        {!account && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-amber-200">
                  Instagram Business Account Not Connected
                </div>
                <p className="text-xs text-amber-200/80 mt-0.5">
                  You can generate stories and render videos right now, but publishing requires connecting an Instagram Professional account via Meta OAuth.
                </p>
              </div>
            </div>
            <Link
              href="/settings"
              className="px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-semibold text-amber-100 shrink-0"
            >
              Connect Instagram →
            </Link>
          </div>
        )}

        {/* KPI Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>INSTAGRAM STATUS</span>
              <Instagram className="h-4 w-4 text-pink-400" />
            </div>
            <div className="mt-3 text-xl font-bold text-white">
              {account ? `@${account.username}` : "Not Connected"}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {account?.followers_count != null
                ? `${account.followers_count.toLocaleString()} followers`
                : "Meta Graph API v27.0"}
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>AWAITING APPROVAL</span>
              <CheckCircle2 className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-3 text-2xl font-bold text-white">{pendingCount}</div>
            <Link href="/approvals" className="mt-1 inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline">
              Review approval queue <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>PUBLISHED REELS</span>
              <Send className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-3 text-2xl font-bold text-white">{publishedPosts?.length || 0}</div>
            <div className="mt-1 text-xs text-slate-400">
              {automation?.enabled
                ? `Auto-schedule: ${automation.reels_per_week}/wk`
                : "Weekly automation paused"}
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>TOTAL AI & RENDER COST</span>
              <DollarSign className="h-4 w-4 text-violet-400" />
            </div>
            <div className="mt-3 text-2xl font-bold text-white">${totalSpendUsd.toFixed(4)}</div>
            <div className="mt-1 text-xs text-slate-400">Tracked across Gemini, TTS & Video</div>
          </div>
        </div>

        {/* Active Render Jobs + Recent Stories */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-base text-white flex items-center gap-2">
                <Film className="h-4 w-4 text-cyan-400" />
                Cloud Video Render Pipeline
              </h2>
              <Link href="/videos" className="text-xs text-cyan-400 hover:underline">
                View all
              </Link>
            </div>

            {!videos || videos.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No video renders queued yet. Generate a story in Create Studio to start rendering.
              </p>
            ) : (
              <div className="space-y-3">
                {videos.map((v) => {
                  const st = Array.isArray(v.stories) ? v.stories[0] : v.stories;
                  return (
                    <div
                      key={v.id}
                      className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800/90 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-200 truncate">
                          {st?.title || "Untitled Cartoon Reel"}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-800 text-cyan-300 font-mono text-[11px]">
                          {v.status}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all"
                          style={{ width: `${v.progress_pct}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-400 flex items-center justify-between">
                        <span>{v.current_step}</span>
                        <span>{v.progress_pct}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-base text-white flex items-center gap-2">
                <Clock className="h-4 w-4 text-violet-400" />
                Recent Story Blueprints
              </h2>
              <Link href="/stories" className="text-xs text-cyan-400 hover:underline">
                Manage stories
              </Link>
            </div>

            {!stories || stories.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No stories generated yet. Use AI Story Studio to generate concepts and scripts.
              </p>
            ) : (
              <div className="space-y-3">
                {stories.map((s) => (
                  <div
                    key={s.id}
                    className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800/90 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{s.title}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{s.story_category}</div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-violet-500/10 border border-violet-500/30 text-[11px] font-medium text-violet-300 shrink-0">
                      {s.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
