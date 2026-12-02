-- ==============================================================================
-- 001_initial_schema.sql
-- Production PostgreSQL Schema for AI Instagram Reel Studio
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper function for automatic updated_at timestamps
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  notification_email TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create profile and default automation settings on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, notification_email)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.email
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.automation_settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 2. CONNECTED_ACCOUNTS (Official Meta Instagram Business Graph API)
CREATE TABLE IF NOT EXISTS public.connected_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL DEFAULT 'instagram' CHECK (platform = 'instagram'),
  ig_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  account_type TEXT NOT NULL DEFAULT 'BUSINESS',
  profile_picture_url TEXT,
  followers_count INTEGER,
  access_token_encrypted TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  scopes TEXT[] NOT NULL DEFAULT ARRAY['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_insights'],
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'expired', 'disconnected')),
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, ig_user_id)
);

CREATE TRIGGER trg_connected_accounts_updated_at
  BEFORE UPDATE ON public.connected_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. STORIES
CREATE TABLE IF NOT EXISTS public.stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  logline TEXT NOT NULL,
  story_category TEXT NOT NULL,
  hook_style TEXT NOT NULL,
  animation_style TEXT NOT NULL DEFAULT '2D Stylized Cinematic',
  target_duration_sec INTEGER NOT NULL DEFAULT 35 CHECK (target_duration_sec BETWEEN 15 AND 90),
  character_bible JSONB NOT NULL DEFAULT '[]'::jsonb,
  full_script TEXT NOT NULL,
  caption TEXT NOT NULL,
  hashtags TEXT[] NOT NULL DEFAULT '{}',
  target_audience TEXT NOT NULL,
  ai_reasoning TEXT NOT NULL,
  research_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'script_ready', 'rendering', 'ready_for_approval', 'approved', 'rejected', 'published')
  ),
  regenerated_from_story_id UUID REFERENCES public.stories(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_stories_user_status ON public.stories(user_id, status, created_at DESC);

CREATE TRIGGER trg_stories_updated_at
  BEFORE UPDATE ON public.stories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. STORY_SCENES
CREATE TABLE IF NOT EXISTS public.story_scenes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scene_number INTEGER NOT NULL,
  duration_sec NUMERIC(5,2) NOT NULL DEFAULT 5.0,
  narration_text TEXT NOT NULL,
  subtitle_text TEXT NOT NULL,
  visual_prompt TEXT NOT NULL,
  camera_movement TEXT NOT NULL DEFAULT 'slow_push_in',
  transition_out TEXT NOT NULL DEFAULT 'crossfade',
  sound_cue TEXT,
  asset_image_url TEXT,
  asset_video_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'generating', 'completed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (story_id, scene_number)
);

CREATE INDEX idx_story_scenes_story ON public.story_scenes(story_id, scene_number);

CREATE TRIGGER trg_story_scenes_updated_at
  BEFORE UPDATE ON public.story_scenes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. GENERATED_VIDEOS
CREATE TABLE IF NOT EXISTS public.generated_videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  render_job_id TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (
    status IN ('queued', 'generating_scenes', 'generating_voiceover', 'rendering_ffmpeg', 'quality_control', 'ready', 'failed')
  ),
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  current_step TEXT NOT NULL DEFAULT 'Queued for cloud rendering worker',
  video_storage_path TEXT,
  video_public_url TEXT,
  thumbnail_public_url TEXT,
  subtitle_srt TEXT,
  duration_sec NUMERIC(6,2),
  width INTEGER NOT NULL DEFAULT 1080,
  height INTEGER NOT NULL DEFAULT 1920,
  fps INTEGER NOT NULL DEFAULT 30,
  qc_passed BOOLEAN NOT NULL DEFAULT FALSE,
  qc_report JSONB NOT NULL DEFAULT '{}'::jsonb,
  estimated_cost_usd NUMERIC(10,4) NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_generated_videos_user ON public.generated_videos(user_id, created_at DESC);

CREATE TRIGGER trg_generated_videos_updated_at
  BEFORE UPDATE ON public.generated_videos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. APPROVALS (Single-Use Expiring Token Gated)
CREATE TABLE IF NOT EXISTS public.approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  video_id UUID NOT NULL REFERENCES public.generated_videos(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  approve_token_hash TEXT UNIQUE NOT NULL,
  reject_token_hash TEXT UNIQUE NOT NULL,
  token_expires_at TIMESTAMPTZ NOT NULL,
  token_used_at TIMESTAMPTZ,
  edited_caption TEXT,
  edited_hashtags TEXT[],
  rejection_feedback TEXT,
  email_sent_at TIMESTAMPTZ,
  resend_message_id TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (video_id)
);

CREATE INDEX idx_approvals_user_status ON public.approvals(user_id, status, created_at DESC);

CREATE TRIGGER trg_approvals_updated_at
  BEFORE UPDATE ON public.approvals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. PUBLISHED_POSTS (Idempotency-Protected Meta Graph API Publishing)
CREATE TABLE IF NOT EXISTS public.published_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.connected_accounts(id) ON DELETE RESTRICT,
  approval_id UUID NOT NULL UNIQUE REFERENCES public.approvals(id) ON DELETE RESTRICT,
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE RESTRICT,
  video_id UUID NOT NULL UNIQUE REFERENCES public.generated_videos(id) ON DELETE RESTRICT,
  idempotency_key TEXT UNIQUE NOT NULL,
  ig_container_id TEXT,
  ig_media_id TEXT UNIQUE,
  permalink TEXT,
  caption_published TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'creating_container' CHECK (
    status IN ('creating_container', 'processing_container', 'published', 'failed')
  ),
  error_message TEXT,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_published_posts_user ON public.published_posts(user_id, created_at DESC);

CREATE TRIGGER trg_published_posts_updated_at
  BEFORE UPDATE ON public.published_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. POST_ANALYTICS (Real Meta Insights Only — Nullable When Unsupported)
CREATE TABLE IF NOT EXISTS public.post_analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  published_post_id UUID NOT NULL REFERENCES public.published_posts(id) ON DELETE CASCADE,
  ig_media_id TEXT NOT NULL,
  snapshot_window TEXT NOT NULL DEFAULT 'sync' CHECK (snapshot_window IN ('24h', '72h', '7d', 'sync')),
  views INTEGER,
  reach INTEGER,
  likes INTEGER,
  comments INTEGER,
  shares INTEGER,
  saves INTEGER,
  avg_watch_time_ms BIGINT,
  total_watch_time_ms BIGINT,
  engagement_rate NUMERIC(7,4),
  comment_sentiment JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_insights JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_post_analytics_post ON public.post_analytics(published_post_id, fetched_at DESC);

-- 9. AUDIENCE_INSIGHTS
CREATE TABLE IF NOT EXISTS public.audience_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.connected_accounts(id) ON DELETE CASCADE,
  followers_count INTEGER,
  reached_accounts_28d INTEGER,
  engaged_accounts_28d INTEGER,
  top_countries JSONB NOT NULL DEFAULT '[]'::jsonb,
  age_gender_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_hours JSONB NOT NULL DEFAULT '[]'::jsonb,
  comment_themes JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audience_insights_user ON public.audience_insights(user_id, fetched_at DESC);

-- 10. AI_LEARNING_MEMORY
CREATE TABLE IF NOT EXISTS public.ai_learning_memory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  story_category TEXT NOT NULL,
  hook_style TEXT NOT NULL,
  selection_weight NUMERIC(6,3) NOT NULL DEFAULT 1.000,
  sample_count INTEGER NOT NULL DEFAULT 0,
  avg_engagement_rate NUMERIC(7,4),
  avg_watch_time_ms BIGINT,
  avg_shares NUMERIC(10,2),
  winning_patterns TEXT NOT NULL DEFAULT 'Baseline prior weight; awaiting post-publish telemetry.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, story_category, hook_style)
);

-- 11. GENERATION_COSTS
CREATE TABLE IF NOT EXISTS public.generation_costs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  story_id UUID REFERENCES public.stories(id) ON DELETE SET NULL,
  video_id UUID REFERENCES public.generated_videos(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  units NUMERIC(12,4) NOT NULL DEFAULT 1,
  estimated_cost_usd NUMERIC(10,4) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_generation_costs_user ON public.generation_costs(user_id, created_at DESC);

-- 12. AUTOMATION_SETTINGS
CREATE TABLE IF NOT EXISTS public.automation_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reels_per_week INTEGER NOT NULL DEFAULT 3 CHECK (reels_per_week BETWEEN 1 AND 14),
  schedule_days TEXT[] NOT NULL DEFAULT ARRAY['MON', 'WED', 'FRI'],
  schedule_hour_utc INTEGER NOT NULL DEFAULT 14 CHECK (schedule_hour_utc BETWEEN 0 AND 23),
  default_animation_style TEXT NOT NULL DEFAULT '2D Stylized Cinematic',
  default_duration_sec INTEGER NOT NULL DEFAULT 35 CHECK (default_duration_sec BETWEEN 15 AND 90),
  auto_research BOOLEAN NOT NULL DEFAULT TRUE,
  last_triggered_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_automation_settings_updated_at
  BEFORE UPDATE ON public.automation_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 13. SCHEDULED_JOBS
CREATE TABLE IF NOT EXISTS public.scheduled_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL CHECK (job_type IN ('weekly_pipeline', 'video_render', 'analytics_sync', 'regeneration')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scheduled_jobs_status ON public.scheduled_jobs(status, scheduled_for);
