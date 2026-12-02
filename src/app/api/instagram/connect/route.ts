import crypto from "crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { buildInstagramOAuthUrl } from "@/lib/instagram/graph-api";

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.redirect(new URL("/login", process.env.NEXT_PUBLIC_APP_URL));
    }

    if (!process.env.META_APP_ID || !process.env.META_APP_SECRET) {
      return NextResponse.redirect(
        new URL("/settings?ig_error=missing_meta_credentials", process.env.NEXT_PUBLIC_APP_URL)
      );
    }

    const state = crypto.randomBytes(24).toString("hex");
    const cookieStore = await cookies();
    cookieStore.set("ig_oauth_state", state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 600,
      path: "/",
    });

    const oauthUrl = buildInstagramOAuthUrl(state);
    return NextResponse.redirect(oauthUrl);
  } catch (err) {
    const msg = encodeURIComponent(err instanceof Error ? err.message : "OAuth init failed");
    return NextResponse.redirect(
      new URL(`/settings?ig_error=${msg}`, process.env.NEXT_PUBLIC_APP_URL)
    );
  }
}
