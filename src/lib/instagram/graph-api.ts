const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION || "v27.0";
const GRAPH_BASE = `https://graph.instagram.com/${GRAPH_VERSION}`;
const FACEBOOK_OAUTH_BASE = `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`;
const FACEBOOK_GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export function buildInstagramOAuthUrl(state: string): string {
  const appId = process.env.META_APP_ID;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appId || !appUrl) {
    throw new Error("META_APP_ID or NEXT_PUBLIC_APP_URL is missing.");
  }

  const redirectUri = `${appUrl}/api/instagram/callback`;
  const scopes = [
    "instagram_basic",
    "instagram_content_publish",
    "instagram_manage_insights",
    "instagram_manage_comments",
    "pages_show_list",
    "pages_read_engagement",
  ].join(",");

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    scope: scopes,
    response_type: "code",
  });

  return `${FACEBOOK_OAUTH_BASE}?${params.toString()}`;
}

export async function exchangeCodeForInstagramBusinessAccount(code: string): Promise<{
  igUserId: string;
  username: string;
  accountType: string;
  profilePictureUrl: string | null;
  followersCount: number | null;
  longLivedToken: string;
  expiresAtIso: string;
}> {
  const appId = process.env.META_APP_ID!;
  const appSecret = process.env.META_APP_SECRET!;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/instagram/callback`;

  // 1. Exchange authorization code for short-lived user token
  const tokenParams = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  });
  const shortRes = await fetch(`${FACEBOOK_GRAPH_BASE}/oauth/access_token?${tokenParams.toString()}`);
  const shortData = await shortRes.json();
  if (!shortRes.ok || !shortData.access_token) {
    throw new Error(`Meta OAuth token exchange failed: ${JSON.stringify(shortData)}`);
  }

  // 2. Exchange for 60-day long-lived token
  const longParams = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortData.access_token,
  });
  const longRes = await fetch(`${FACEBOOK_GRAPH_BASE}/oauth/access_token?${longParams.toString()}`);
  const longData = await longRes.json();
  if (!longRes.ok || !longData.access_token) {
    throw new Error(`Meta long-lived token exchange failed: ${JSON.stringify(longData)}`);
  }

  const longLivedToken: string = longData.access_token;
  const expiresInSec: number = longData.expires_in || 60 * 24 * 3600;
  const expiresAtIso = new Date(Date.now() + expiresInSec * 1000).toISOString();

  // 3. Discover connected Facebook Pages and linked Instagram Business Account
  const pagesRes = await fetch(
    `${FACEBOOK_GRAPH_BASE}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,profile_picture_url,followers_count}&access_token=${encodeURIComponent(
      longLivedToken
    )}`
  );
  const pagesData = await pagesRes.json();
  if (!pagesRes.ok) {
    throw new Error(`Failed to fetch connected Facebook Pages: ${JSON.stringify(pagesData)}`);
  }

  const pageWithIg = (pagesData.data || []).find(
    (p: { instagram_business_account?: { id: string } }) => p.instagram_business_account?.id
  );

  if (!pageWithIg) {
    throw new Error(
      "No Instagram Business Account linked to your Facebook Pages was found. Convert your Instagram account to Business and link it to a Facebook Page."
    );
  }

  const ig = pageWithIg.instagram_business_account;
  return {
    igUserId: ig.id,
    username: ig.username || "instagram_business",
    accountType: "BUSINESS",
    profilePictureUrl: ig.profile_picture_url || null,
    followersCount: typeof ig.followers_count === "number" ? ig.followers_count : null,
    longLivedToken: pageWithIg.access_token || longLivedToken,
    expiresAtIso,
  };
}

/**
 * Official 3-step Meta Graph API Reels Publishing Pipeline:
 * 1. POST /{ig-user-id}/media (media_type=REELS, video_url, caption, share_to_feed=true)
 * 2. Poll GET /{container-id}?fields=status_code until FINISHED
 * 3. POST /{ig-user-id}/media_publish (creation_id)
 */
export async function publishReelToInstagram(params: {
  igUserId: string;
  accessToken: string;
  videoUrl: string;
  caption: string;
  coverUrl?: string | null;
  onContainerCreated?: (containerId: string) => Promise<void>;
}): Promise<{
  containerId: string;
  mediaId: string;
  permalink: string | null;
}> {
  // Step 1: Create Reels media container
  const createBody: Record<string, unknown> = {
    media_type: "REELS",
    video_url: params.videoUrl,
    caption: params.caption,
    share_to_feed: true,
    access_token: params.accessToken,
  };
  if (params.coverUrl) {
    createBody.cover_url = params.coverUrl;
  }

  const createRes = await fetch(`${FACEBOOK_GRAPH_BASE}/${params.igUserId}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(createBody),
  });
  const createData = await createRes.json();
  if (!createRes.ok || !createData.id) {
    throw new Error(`Meta Reels container creation failed: ${JSON.stringify(createData)}`);
  }

  const containerId: string = createData.id;
  if (params.onContainerCreated) {
    await params.onContainerCreated(containerId);
  }

  // Step 2: Poll container status until FINISHED (up to 12 attempts * 5s = 60s)
  let statusCode = "IN_PROGRESS";
  for (let attempt = 0; attempt < 12; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const statusRes = await fetch(
      `${FACEBOOK_GRAPH_BASE}/${containerId}?fields=status_code,status&access_token=${encodeURIComponent(
        params.accessToken
      )}`
    );
    const statusData = await statusRes.json();
    statusCode = statusData.status_code || "IN_PROGRESS";

    if (statusCode === "FINISHED") {
      break;
    }
    if (statusCode === "ERROR" || statusCode === "EXPIRED") {
      throw new Error(`Meta media container failed (${statusCode}): ${JSON.stringify(statusData)}`);
    }
  }

  if (statusCode !== "FINISHED") {
    throw new Error(
      `Meta container ${containerId} still processing (${statusCode}). Retry publish safely with the same idempotency key.`
    );
  }

  // Step 3: Publish container
  const publishRes = await fetch(`${FACEBOOK_GRAPH_BASE}/${params.igUserId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      creation_id: containerId,
      access_token: params.accessToken,
    }),
  });
  const publishData = await publishRes.json();
  if (!publishRes.ok || !publishData.id) {
    throw new Error(`Meta media_publish failed: ${JSON.stringify(publishData)}`);
  }

  const mediaId: string = publishData.id;

  // Fetch permalink
  let permalink: string | null = null;
  try {
    const mediaRes = await fetch(
      `${FACEBOOK_GRAPH_BASE}/${mediaId}?fields=id,permalink&access_token=${encodeURIComponent(
        params.accessToken
      )}`
    );
    const mediaData = await mediaRes.json();
    if (mediaRes.ok && mediaData.permalink) {
      permalink = mediaData.permalink;
    }
  } catch {
    permalink = null;
  }

  return { containerId, mediaId, permalink };
}

/**
 * Fetches real supported Instagram Reels insights.
 * Strictly returns null for any metric unavailable from Meta Graph API — never fabricates data.
 */
export async function fetchReelInsights(params: {
  igMediaId: string;
  accessToken: string;
}): Promise<{
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  avgWatchTimeMs: number | null;
  totalWatchTimeMs: number | null;
  rawPayload: Record<string, unknown>;
}> {
  const metrics = [
    "views",
    "reach",
    "likes",
    "comments",
    "shares",
    "saved",
    "ig_reels_avg_watch_time",
    "ig_reels_video_view_total_time",
  ].join(",");

  const res = await fetch(
    `${FACEBOOK_GRAPH_BASE}/${params.igMediaId}/insights?metric=${metrics}&access_token=${encodeURIComponent(
      params.accessToken
    )}`
  );
  const data = await res.json();

  if (!res.ok) {
    throw new Error(`Meta insights API error: ${JSON.stringify(data)}`);
  }

  const metricMap: Record<string, number | null> = {};
  for (const item of data.data || []) {
    const val = item?.values?.[0]?.value;
    metricMap[item.name] = typeof val === "number" ? val : null;
  }

  return {
    views: metricMap.views ?? null,
    reach: metricMap.reach ?? null,
    likes: metricMap.likes ?? null,
    comments: metricMap.comments ?? null,
    shares: metricMap.shares ?? null,
    saves: metricMap.saved ?? null,
    avgWatchTimeMs: metricMap.ig_reels_avg_watch_time ?? null,
    totalWatchTimeMs: metricMap.ig_reels_video_view_total_time ?? null,
    rawPayload: data,
  };
}
