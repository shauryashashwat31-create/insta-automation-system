import { redirect } from "next/navigation";
import { ExternalLink, Send } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";

export default async function PublishedPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: posts } = await supabase
    .from("published_posts")
    .select(
      `
      *,
      stories ( title, story_category ),
      generated_videos ( video_public_url ),
      post_analytics ( views, reach, likes, comments, shares, saves, fetched_at )
    `
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  return (
    <AppShell userEmail={user.email}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Send className="h-6 w-6 text-emerald-400" />
            Published Instagram Reels
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Official Meta Instagram Graph API publications with container IDs, media IDs, and verified insights.
          </p>
        </div>

        {!posts || posts.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#0f1420] border border-slate-800 text-center text-sm text-slate-400">
            No Reels published yet. Approve a rendered Reel in the Approval Centre to publish via the official Instagram Graph API.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {posts.map((post) => {
              const story = Array.isArray(post.stories) ? post.stories[0] : post.stories;
              const analyticsList = Array.isArray(post.post_analytics) ? post.post_analytics : [];
              const latest = analyticsList[0];

              return (
                <div
                  key={post.id}
                  className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] text-cyan-400 font-semibold">
                        {story?.story_category}
                      </span>
                      <h2 className="text-lg font-bold text-white">{story?.title}</h2>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-mono text-emerald-300">
                      {post.status}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 line-clamp-3">{post.caption_published}</p>

                  <div className="grid grid-cols-4 gap-2 text-center p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                    <div>
                      <div className="text-slate-400 text-[11px]">Views</div>
                      <div className="font-bold text-white mt-0.5">
                        {latest?.views != null ? latest.views.toLocaleString() : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 text-[11px]">Reach</div>
                      <div className="font-bold text-white mt-0.5">
                        {latest?.reach != null ? latest.reach.toLocaleString() : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 text-[11px]">Shares</div>
                      <div className="font-bold text-white mt-0.5">
                        {latest?.shares != null ? latest.shares.toLocaleString() : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 text-[11px]">Saves</div>
                      <div className="font-bold text-white mt-0.5">
                        {latest?.saves != null ? latest.saves.toLocaleString() : "—"}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-800">
                    <span className="font-mono">IG Media ID: {post.ig_media_id || "Pending"}</span>
                    {post.permalink && (
                      <a
                        href={post.permalink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                      >
                        View on Instagram <ExternalLink className="h-3 w-3" />
                      </a>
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
