# AI Cartoon Reel Studio — Autonomous Cloud Instagram Production Platform

A production-ready, cloud-native **Next.js (App Router) + TypeScript + Tailwind CSS + Supabase + External FFmpeg/AI Render Worker** web application engineered for GitHub + Vercel + Supabase deployment.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    VERCEL (Next.js 16 App Router + TypeScript)              │
│  Pages: /dashboard, /create, /stories, /videos, /approvals, /published,     │
│         /analytics, /audience, /settings, /login, /approve/[token]          │
│  API Routes:                                                                │
│   • /api/stories/generate & /api/stories/[id]/scenes/[sceneId]/regenerate   │
│   • /api/videos/render (Signed HMAC job dispatch)                           │
│   • /api/webhooks/render-status (QC Gate + Single-Use Tokens + Resend)      │
│   • /api/approvals/token & /api/approvals/[id]/decision                     │
│   • /api/instagram/connect | callback | disconnect                          │
│   • /api/analytics/sync & /api/cron/scheduler & /api/cron/analytics         │
└──────────────┬───────────────────────────────────────┬──────────────────────┘
               │                                       │
               ▼                                       ▼
┌──────────────────────────────┐        ┌─────────────────────────────────────┐
│          SUPABASE            │        │   EXTERNAL CLOUD RENDER WORKER      │
│ • PostgreSQL (13 RLS Tables) │        │   (Docker + Node + FFmpeg on        │
│ • Supabase Auth (SSR)        │◄───────┤    Railway / Render / Fly.io)       │
│ • Supabase Storage           │        │ • Imagen 4 Cartoon Scene Frames     │
│   (`reels-media` CDN bucket) │        │ • ElevenLabs Voiceover Synthesis    │
└──────────────────────────────┘        │ • 1080×1920 30fps MP4 + SRT Burn    │
                                        └─────────────────────────────────────┘
               │                                       │
               ▼                                       ▼
┌──────────────────────────────┐        ┌─────────────────────────────────────┐
│       RESEND EMAIL API       │        │   META INSTAGRAM GRAPH API (v27.0)  │
│ • Single-use expiring links  │        │ • Official OAuth Business Login     │
│ • Approve & Publish / Reject │        │ • 3-Step REELS Container Publishing │
└──────────────────────────────┘        │ • Verified Post & Audience Insights │
                                        └─────────────────────────────────────┘
```

## Quick Start & Cloud Deployment

### 1. Create Supabase Project & Run SQL Migrations
1. Create a new project in [Supabase](https://supabase.com).
2. Open the **SQL Editor** and execute `supabase/migrations/001_initial_schema.sql` followed by `supabase/migrations/002_rls_policies.sql`.
3. Copy your `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

### 2. Deploy External Cloud Render Worker (`/render-worker`)
Because Vercel serverless functions have strict execution duration and binary size limits, long video generation and FFmpeg rendering execute inside the standalone Docker worker in `/render-worker`:
1. Deploy `/render-worker` to **Railway**, **Render**, or **Fly.io** using `render-worker/Dockerfile`.
2. Configure `RENDER_WORKER_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and `ELEVENLABS_API_KEY`.
3. Copy the worker's public HTTPS URL as `RENDER_WORKER_URL` for Vercel.

### 3. Deploy Web Studio to Vercel via GitHub
1. Push this repository to GitHub.
2. Import the repository into [Vercel](https://vercel.com).
3. Add all variables from `.env.example` into Vercel Project Settings → Environment Variables.
4. Deploy. Vercel Cron (`vercel.json`) automatically triggers `/api/cron/scheduler` hourly and `/api/cron/analytics` every 6 hours.

### 4. Connect Meta Instagram Business API & Resend
1. Create a Meta App in [Meta for Developers](https://developers.facebook.com) with **Instagram Graph API** (`instagram_basic`, `instagram_content_publish`, `instagram_manage_insights`, `pages_show_list`).
2. Add `https://<your-vercel-domain>/api/instagram/callback` to Valid OAuth Redirect URIs.
3. Verify your sending domain in [Resend](https://resend.com) and set `RESEND_API_KEY` and `RESEND_FROM_EMAIL`.
4. Log into `/settings` in your deployed web app and click **Connect Instagram Business Account**.
