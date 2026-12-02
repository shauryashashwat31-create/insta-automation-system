-- ==============================================================================
-- 002_rls_policies.sql
-- Strict Row Level Security (RLS) across all 13 tables & Storage bucket
-- ==============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connected_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_scenes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generated_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.published_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_analytics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audience_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_learning_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generation_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_jobs ENABLE ROW LEVEL SECURITY;

-- Profiles
CREATE POLICY "Users read own profile" ON public.profiles
  FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = id);

-- Connected Accounts
CREATE POLICY "Users manage own connected accounts" ON public.connected_accounts
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Stories
CREATE POLICY "Users manage own stories" ON public.stories
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Story Scenes
CREATE POLICY "Users manage own story scenes" ON public.story_scenes
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Generated Videos
CREATE POLICY "Users manage own generated videos" ON public.generated_videos
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Approvals
CREATE POLICY "Users manage own approvals" ON public.approvals
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Published Posts
CREATE POLICY "Users read own published posts" ON public.published_posts
  FOR SELECT USING (auth.uid() = user_id);

-- Post Analytics
CREATE POLICY "Users read own post analytics" ON public.post_analytics
  FOR SELECT USING (auth.uid() = user_id);

-- Audience Insights
CREATE POLICY "Users read own audience insights" ON public.audience_insights
  FOR SELECT USING (auth.uid() = user_id);

-- AI Learning Memory
CREATE POLICY "Users manage own learning memory" ON public.ai_learning_memory
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Generation Costs
CREATE POLICY "Users read own generation costs" ON public.generation_costs
  FOR SELECT USING (auth.uid() = user_id);

-- Automation Settings
CREATE POLICY "Users manage own automation settings" ON public.automation_settings
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Scheduled Jobs
CREATE POLICY "Users read own scheduled jobs" ON public.scheduled_jobs
  FOR SELECT USING (auth.uid() = user_id);

-- Storage Bucket for Rendered Reels (Public read required for Meta Graph API video_url ingestion)
INSERT INTO storage.buckets (id, name, public)
VALUES ('reels-media', 'reels-media', TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public read access for rendered reels"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'reels-media');

CREATE POLICY "Authenticated users upload own reels media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'reels-media'
    AND auth.role() = 'authenticated'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
