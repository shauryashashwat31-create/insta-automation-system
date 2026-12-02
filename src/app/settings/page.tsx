"use client";

import React, { useEffect, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Instagram,
  Loader2,
  Pause,
  Play,
  Save,
  Unlink,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { createClient } from "@/lib/supabase/client";
import { ANIMATION_STYLES } from "@/lib/ai/story-engine";

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

export default function SettingsPage() {
  const [account, setAccount] = useState<{
    username: string;
    ig_user_id: string;
    status: string;
    token_expires_at: string | null;
  } | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [reelsPerWeek, setReelsPerWeek] = useState(3);
  const [scheduleDays, setScheduleDays] = useState<string[]>(["MON", "WED", "FRI"]);
  const [scheduleHourUtc, setScheduleHourUtc] = useState(14);
  const [defaultStyle, setDefaultStyle] = useState<string>(ANIMATION_STYLES[0]);
  const [defaultDuration, setDefaultDuration] = useState(35);
  const [notificationEmail, setNotificationEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function loadSettings() {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const [{ data: acc }, { data: sched }, { data: prof }] = await Promise.all([
      supabase
        .from("connected_accounts")
        .select("username, ig_user_id, status, token_expires_at")
        .eq("user_id", user.id)
        .eq("status", "connected")
        .maybeSingle(),
      supabase.from("automation_settings").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("profiles").select("notification_email, email").eq("id", user.id).maybeSingle(),
    ]);

    setAccount(acc);
    if (sched) {
      setEnabled(Boolean(sched.enabled));
      setReelsPerWeek(sched.reels_per_week || 3);
      setScheduleDays(sched.schedule_days || ["MON", "WED", "FRI"]);
      setScheduleHourUtc(sched.schedule_hour_utc ?? 14);
      setDefaultStyle(sched.default_animation_style || ANIMATION_STYLES[0]);
      setDefaultDuration(sched.default_duration_sec || 35);
    }
    setNotificationEmail(prof?.notification_email || prof?.email || user.email || "");
  }

  useEffect(() => {
    loadSettings();
  }, []);

  function toggleDay(day: string) {
    setScheduleDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  }

  async function handleSaveSettings() {
    setSaving(true);
    setStatusMsg(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    await Promise.all([
      supabase.from("automation_settings").upsert(
        {
          user_id: user.id,
          enabled,
          reels_per_week: reelsPerWeek,
          schedule_days: scheduleDays,
          schedule_hour_utc: scheduleHourUtc,
          default_animation_style: defaultStyle,
          default_duration_sec: defaultDuration,
        },
        { onConflict: "user_id" }
      ),
      supabase
        .from("profiles")
        .update({ notification_email: notificationEmail })
        .eq("id", user.id),
    ]);

    setSaving(false);
    setStatusMsg("Automation schedule & approval email preferences saved.");
  }

  async function handleDisconnect() {
    await fetch("/api/instagram/disconnect", { method: "POST" });
    setAccount(null);
    setStatusMsg("Instagram Business account disconnected.");
  }

  return (
    <AppShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-white">Platform Connections & Weekly Automation</h1>
          <p className="text-sm text-slate-400 mt-1">
            Configure official Meta Instagram OAuth, approval email delivery, and cloud Vercel Cron scheduling.
          </p>
        </div>

        {statusMsg && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
            {statusMsg}
          </div>
        )}

        {/* Instagram Connection Card */}
        <div className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-amber-500 via-pink-500 to-violet-600 flex items-center justify-center">
                <Instagram className="h-5 w-5 text-white" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">
                  Meta Instagram Business Graph API (v27.0)
                </h2>
                <p className="text-xs text-slate-400">
                  Official OAuth connection with AES-256-GCM encrypted token storage.
                </p>
              </div>
            </div>

            {account ? (
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" /> @{account.username}
                </span>
                <button
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200"
                >
                  <Unlink className="h-3.5 w-3.5" /> Disconnect
                </button>
              </div>
            ) : (
              <a
                href="/api/instagram/connect"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-violet-600 hover:from-pink-500 hover:to-violet-500 text-xs font-semibold text-white"
              >
                <Instagram className="h-4 w-4" /> Connect Instagram Business Account
              </a>
            )}
          </div>
        </div>

        {/* Weekly Automation Scheduler */}
        <div className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <CalendarClock className="h-5 w-5 text-cyan-400" />
              <div>
                <h2 className="text-base font-semibold text-white">
                  Autonomous Weekly Reel Pipeline
                </h2>
                <p className="text-xs text-slate-400">
                  Runs Research → Story → Scenes → Cloud Render → QC → Email Approval. Never publishes without approval.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setEnabled(!enabled)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition ${
                enabled
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                  : "bg-slate-900 border-slate-700 text-slate-300"
              }`}
            >
              {enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {enabled ? "Automation Active (Click to Pause)" : "Automation Paused (Click to Resume)"}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs text-slate-400 mb-2">Production Days (UTC)</label>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((day) => {
                  const active = scheduleDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDay(day)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        active
                          ? "bg-violet-600/25 border-violet-500 text-white"
                          : "bg-slate-950 border-slate-800 text-slate-400"
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-2">
                Trigger Hour (UTC 0–23)
              </label>
              <input
                type="number"
                min={0}
                max={23}
                value={scheduleHourUtc}
                onChange={(e) => setScheduleHourUtc(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-2">Default Animation Style</label>
              <select
                value={defaultStyle}
                onChange={(e) => setDefaultStyle(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                {ANIMATION_STYLES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-2">
                Approval Notification Email (Resend)
              </label>
              <input
                type="email"
                value={notificationEmail}
                onChange={(e) => setNotificationEmail(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSaveSettings}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 text-xs font-semibold text-white"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Save Configuration
          </button>
        </div>
      </div>
    </AppShell>
  );
}
