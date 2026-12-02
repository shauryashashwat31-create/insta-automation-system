import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";

export default async function StoriesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: stories } = await supabase
    .from("stories")
    .select("*, story_scenes(count)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  return (
    <AppShell userEmail={user.email}>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <BookOpen className="h-6 w-6 text-violet-400" />
              Story Blueprint Library
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Every generated script, character bible, and strategic AI selection rationale.
            </p>
          </div>
          <Link
            href="/create"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
          >
            <Sparkles className="h-4 w-4" /> Create Story
          </Link>
        </div>

        {!stories || stories.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#0f1420] border border-slate-800 text-center">
            <p className="text-sm text-slate-400">No stories created yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {stories.map((story) => (
              <div
                key={story.id}
                className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-[11px] text-cyan-300">
                      {story.story_category}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-[11px] font-mono text-slate-300">
                      {story.status}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-white">{story.title}</h2>
                  <p className="text-xs text-slate-300 leading-relaxed">{story.logline}</p>
                  <p className="text-[11px] text-slate-400">
                    Style: {story.animation_style} • Target: {story.target_duration_sec}s
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-800/80 text-[11px] text-violet-300">
                  <strong>AI Rationale:</strong> {story.ai_reasoning}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
