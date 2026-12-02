import { redirect } from "next/navigation";
import { CheckCircle2, Download, Film, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";

export default async function VideosPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: videos } = await supabase
    .from("generated_videos")
    .select("*, stories(title, story_category, animation_style)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  return (
    <AppShell userEmail={user.email}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Film className="h-6 w-6 text-cyan-400" />
            Rendered Reels & Cloud Pipeline Monitor
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Real-time progress from the external FFmpeg/AI rendering cluster and automated Quality Control reports.
          </p>
        </div>

        {!videos || videos.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#0f1420] border border-slate-800 text-center text-sm text-slate-400">
            No videos rendered yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {videos.map((video) => {
              const story = Array.isArray(video.stories) ? video.stories[0] : video.stories;
              return (
                <div
                  key={video.id}
                  className="p-5 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    {video.video_public_url ? (
                      <video
                        src={video.video_public_url}
                        controls
                        playsInline
                        className="w-full aspect-[9/16] max-h-80 object-cover rounded-xl bg-black border border-slate-800"
                      />
                    ) : (
                      <div className="w-full aspect-[9/16] max-h-80 rounded-xl bg-slate-950 border border-slate-800 flex flex-col items-center justify-center p-6 text-center space-y-3">
                        <div className="text-sm font-semibold text-cyan-300">{video.status}</div>
                        <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-violet-500 to-cyan-400"
                            style={{ width: `${video.progress_pct}%` }}
                          />
                        </div>
                        <p className="text-xs text-slate-400">{video.current_step}</p>
                      </div>
                    )}

                    <div>
                      <h2 className="font-bold text-base text-white">
                        {story?.title || "Untitled Reel"}
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {video.width}×{video.height} • {video.fps} FPS • $
                        {Number(video.estimated_cost_usd || 0).toFixed(4)}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      {video.qc_passed ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          <span className="text-emerald-300">QC Passed</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-amber-400" />
                          <span className="text-amber-300">{video.status}</span>
                        </>
                      )}
                    </span>

                    {video.video_public_url && (
                      <a
                        href={video.video_public_url}
                        download
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-white"
                      >
                        <Download className="h-3.5 w-3.5" /> MP4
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
