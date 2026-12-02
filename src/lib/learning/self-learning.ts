import { SupabaseClient } from "@supabase/supabase-js";

export async function updateLearningMemoryFromAnalytics(
  supabase: SupabaseClient,
  userId: string
): Promise<void> {
  const { data: posts } = await supabase
    .from("published_posts")
    .select(
      `
      id,
      story_id,
      stories ( story_category, hook_style, title ),
      post_analytics ( views, reach, likes, comments, shares, saves, avg_watch_time_ms, engagement_rate, fetched_at )
    `
    )
    .eq("user_id", userId)
    .eq("status", "published");

  if (!posts || posts.length === 0) return;

  type Bucket = {
    category: string;
    hook: string;
    samples: number;
    engRates: number[];
    watchTimes: number[];
    sharesList: number[];
    topTitles: string[];
  };

  const buckets = new Map<string, Bucket>();

  for (const post of posts) {
    const story = Array.isArray(post.stories) ? post.stories[0] : post.stories;
    if (!story) continue;

    const analyticsList = Array.isArray(post.post_analytics) ? post.post_analytics : [];
    if (analyticsList.length === 0) continue;

    // Use the latest snapshot for this post
    const latest = [...analyticsList].sort(
      (a, b) => new Date(b.fetched_at).getTime() - new Date(a.fetched_at).getTime()
    )[0];

    const key = `${story.story_category}::${story.hook_style}`;
    const existing: Bucket = buckets.get(key) || {
      category: story.story_category,
      hook: story.hook_style,
      samples: 0,
      engRates: [],
      watchTimes: [],
      sharesList: [],
      topTitles: [],
    };

    existing.samples += 1;
    if (typeof latest.engagement_rate === "number") existing.engRates.push(latest.engagement_rate);
    if (typeof latest.avg_watch_time_ms === "number") existing.watchTimes.push(latest.avg_watch_time_ms);
    if (typeof latest.shares === "number") existing.sharesList.push(latest.shares);
    existing.topTitles.push(story.title);
    buckets.set(key, existing);
  }

  for (const bucket of buckets.values()) {
    const avgEng =
      bucket.engRates.length > 0
        ? bucket.engRates.reduce((a, b) => a + b, 0) / bucket.engRates.length
        : null;
    const avgWatch =
      bucket.watchTimes.length > 0
        ? Math.round(bucket.watchTimes.reduce((a, b) => a + b, 0) / bucket.watchTimes.length)
        : null;
    const avgShares =
      bucket.sharesList.length > 0
        ? bucket.sharesList.reduce((a, b) => a + b, 0) / bucket.sharesList.length
        : null;

    // Bounded Bayesian/EMA selection weight between 0.40 and 2.50
    const engBoost = avgEng !== null ? Math.min(1.0, avgEng * 8) : 0;
    const shareBoost = avgShares !== null ? Math.min(0.5, avgShares * 0.02) : 0;
    const weight = Number(Math.max(0.4, Math.min(2.5, 1.0 + engBoost + shareBoost)).toFixed(3));

    const summary = `Observed ${bucket.samples} published Reel(s). ${
      avgEng !== null ? `Avg engagement ${(avgEng * 100).toFixed(2)}%. ` : ""
    }${avgWatch !== null ? `Avg watch time ${(avgWatch / 1000).toFixed(1)}s. ` : ""}Reference stories: ${bucket.topTitles
      .slice(0, 3)
      .join(", ")}.`;

    await supabase.from("ai_learning_memory").upsert(
      {
        user_id: userId,
        story_category: bucket.category,
        hook_style: bucket.hook,
        selection_weight: weight,
        sample_count: bucket.samples,
        avg_engagement_rate: avgEng,
        avg_watch_time_ms: avgWatch,
        avg_shares: avgShares,
        winning_patterns: summary,
      },
      { onConflict: "user_id,story_category,hook_style" }
    );
  }
}
