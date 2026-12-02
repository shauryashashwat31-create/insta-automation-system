import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { exchangeCodeForInstagramBusinessAccount } from "@/lib/instagram/graph-api";
import { encryptSecret } from "@/lib/security/tokens";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const errorReason = searchParams.get("error_description") || searchParams.get("error");
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

  if (errorReason) {
    return NextResponse.redirect(
      new URL(`/settings?ig_error=${encodeURIComponent(errorReason)}`, appUrl)
    );
  }

  const cookieStore = await cookies();
  const expectedState = cookieStore.get("ig_oauth_state")?.value;
  cookieStore.delete("ig_oauth_state");

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(
      new URL("/settings?ig_error=invalid_oauth_state", appUrl)
    );
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.redirect(new URL("/login", appUrl));
    }

    const igAccount = await exchangeCodeForInstagramBusinessAccount(code);
    const encryptedToken = encryptSecret(igAccount.longLivedToken);

    const { error } = await supabase.from("connected_accounts").upsert(
      {
        user_id: user.id,
        platform: "instagram",
        ig_user_id: igAccount.igUserId,
        username: igAccount.username,
        account_type: igAccount.accountType,
        profile_picture_url: igAccount.profilePictureUrl,
        followers_count: igAccount.followersCount,
        access_token_encrypted: encryptedToken,
        token_expires_at: igAccount.expiresAtIso,
        status: "connected",
        last_synced_at: new Date().toISOString(),
      },
      { onConflict: "user_id,ig_user_id" }
    );

    if (error) {
      throw new Error(error.message);
    }

    return NextResponse.redirect(new URL("/settings?ig_connected=1", appUrl));
  } catch (err) {
    const msg = encodeURIComponent(err instanceof Error ? err.message : "OAuth callback failed");
    return NextResponse.redirect(new URL(`/settings?ig_error=${msg}`, appUrl));
  }
}
