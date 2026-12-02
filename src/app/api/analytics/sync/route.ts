import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/security/tokens";
import { fetchReelInsights } from "@/lib/instagram/graph-api";
import { updateLearningMemoryFromAnalytics } from "@/lib/learning/self-learning";

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: account } = await supabase
      .from("connected_accounts")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "connected")
      .single();

    if (!account) {
      return NextResponse.json(
        { error: "Connect an Instagram Business Account first to sync real insights." },
        { status: 412 }
      );
    }

    const { data: posts } = await supabase
      .from("published_posts")
      .select("id, ig_media_id")
      .eq("user_id", user.id)
      .eq("status", "published")
      .not("ig_media_id", "is", null);

    if (!posts || posts.length === 0) {
      return NextResponse.json({ syncedCount: 0, message: "No published Reels to sync yet." });
    }

    const accessToken = decryptSecret(account.access_token_encrypted);
    let syncedCount = 0;

    for (const post of posts) {
      if (!post.ig_media_id) continue;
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

      await supabase.from("post_analytics").insert({
        user_id: user.id,
        published_post_id: post.id,
        ig_media_id: post.ig_media_id,
        snapshot_window: "sync",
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

      syncedCount += 1;
    }

    await updateLearningMemoryFromAnalytics(supabase, user.id);

    return NextResponse.json({ ok: true, syncedCount });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Analytics sync failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
