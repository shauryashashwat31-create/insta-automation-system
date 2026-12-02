import { NextResponse } from "next/server";
import { verifyMetaWebhookSignature } from "@/lib/security/tokens";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (
    mode === "subscribe" &&
    token &&
    token === process.env.META_WEBHOOK_VERIFY_TOKEN &&
    challenge
  ) {
    return new Response(challenge, { status: 200 });
  }

  return NextResponse.json({ error: "Webhook verification failed" }, { status: 403 });
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const sig = request.headers.get("x-hub-signature-256");

  if (!verifyMetaWebhookSignature(rawBody, sig)) {
    return NextResponse.json({ error: "Invalid Meta webhook signature" }, { status: 401 });
  }

  return NextResponse.json({ received: true });
}
