import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/security/tokens";
import { fetchReelInsights } from "@/lib/instagram/graph-api";
import { updateLearningMemoryFromAnalytics } from "@/lib/learning/self-learning";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: accounts } = await admin
    .from("connected_accounts")
    .select("*")
    .eq("status", "connected");

  let syncedPosts = 0;

  for (const account of accounts || []) {
    const { data: posts } = await admin
      .from("published_posts")
      .select("id, ig_media_id, published_at")
      .eq("user_id", account.user_id)
      .eq("status", "published")
      .not("ig_media_id", "is", null);

    if (!posts || posts.length === 0) continue;
    const accessToken = decryptSecret(account.access_token_encrypted);

    for (const post of posts) {
      if (!post.ig_media_id) continue;
      const ageHours = post.published_at
        ? (Date.now() - new Date(post.published_at).getTime()) / 3600000
        : 24;
      const windowLabel = ageHours <= 30 ? "24h" : ageHours <= 84 ? "72h" : "7d";

      try {
        const metrics = await fetchReelInsights({
          igMediaId: post.ig_media_id,
          accessToken,
        });
        const interactions =
          (metrics.likes ?? 0) +
          (metrics.comments ?? 0) +
          (metrics.shares ?? 0) +
          (metrics.saves ?? 0);
        const engagementRate =
          metrics.reach && metrics.reach > 0
            ? Number((interactions / metrics.reach).toFixed(4))
            : null;

        await admin.from("post_analytics").insert({
          user_id: account.user_id,
          published_post_id: post.id,
          ig_media_id: post.ig_media_id,
          snapshot_window: windowLabel,
          views: metrics.views,
          reach: metrics.reach,
          likes: metrics.likes,
          comments: metrics.comments,
          shares: metrics.shares,
          saves: metrics.saves,
          avg_watch_time_ms: metrics.avgWatchTimeMs,
          total_watch_time_ms: metrics.totalWatchTimeMs,
          engagement_rate: engagementRate,
          raw_insights: metrics.rawPayload,
        });
        syncedPosts += 1;
      } catch {
        // Continue syncing remaining posts if an individual post insight is not yet available
      }
    }

    await updateLearningMemoryFromAnalytics(admin, account.user_id);
  }

  return NextResponse.json({ ok: true, syncedPosts });
}
