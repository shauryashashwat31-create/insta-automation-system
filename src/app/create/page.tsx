"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Clapperboard,
  Film,
  Lightbulb,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ANIMATION_STYLES, STORY_CATEGORIES } from "@/lib/ai/story-engine";

interface CharacterItem {
  name: string;
  role: string;
  appearance: string;
  outfit_colors: string;
  personality: string;
}

interface IdeaItem {
  title: string;
  logline: string;
  story_category: string;
  hook_style: string;
  opening_hook_line: string;
  target_audience: string;
  why_it_wins: string;
}

interface SceneItem {
  id: string;
  scene_number: number;
  duration_sec: number;
  narration_text: string;
  subtitle_text: string;
  visual_prompt: string;
  camera_movement: string;
  transition_out: string;
}

interface StoryRecord {
  id: string;
  title: string;
  logline: string;
  story_category: string;
  animation_style: string;
  full_script: string;
  caption: string;
  hashtags: string[];
  target_audience: string;
  ai_reasoning: string;
}

export default function CreateStudioPage() {
  const router = useRouter();
  const [category, setCategory] = useState<string>(STORY_CATEGORIES[0]);
  const [animationStyle, setAnimationStyle] = useState<string>(ANIMATION_STYLES[0]);
  const [durationSec, setDurationSec] = useState<number>(35);
  const [conceptTitle, setConceptTitle] = useState("");
  const [conceptLogline, setConceptLogline] = useState("");
  const [characters, setCharacters] = useState<CharacterItem[]>([
    {
      name: "Milo",
      role: "Protagonist",
      appearance: "Expressive 24-year-old cartoon animator with messy dark curls and round glasses",
      outfit_colors: "Mustard yellow hoodie, slate joggers, white sneakers",
      personality: "Curious, earnest, dry humor",
    },
  ]);

  const [ideas, setIdeas] = useState<IdeaItem[]>([]);
  const [loadingIdeas, setLoadingIdeas] = useState(false);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [story, setStory] = useState<StoryRecord | null>(null);
  const [scenes, setScenes] = useState<SceneItem[]>([]);
  const [regeneratingSceneId, setRegeneratingSceneId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [queueingRender, setQueueingRender] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  function addCharacter() {
    setCharacters([
      ...characters,
      {
        name: "",
        role: "Supporting",
        appearance: "",
        outfit_colors: "",
        personality: "",
      },
    ]);
  }

  async function handleGenerateIdeas() {
    setLoadingIdeas(true);
    setError(null);
    try {
      const res = await fetch("/api/stories/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "ideas",
          storyCategory: category,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate story ideas");
      setIdeas(data.ideas || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Idea generation error");
    } finally {
      setLoadingIdeas(false);
    }
  }

  async function handleGenerateFullScript(selectedIdea?: IdeaItem) {
    setGeneratingScript(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/stories/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "full_script",
          conceptTitle: selectedIdea?.title || conceptTitle || undefined,
          conceptLogline: selectedIdea?.logline || conceptLogline || undefined,
          storyCategory: selectedIdea?.story_category || category,
          hookStyle: selectedIdea?.hook_style,
          animationStyle,
          targetDurationSec: durationSec,
          characters: characters.filter((c) => c.name.trim().length > 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Script generation failed");
      setStory(data.story);
      setScenes(data.scenes || []);
      setStatusMsg(`Full script & ${data.scenes?.length || 0} scenes generated ($${data.costUsd}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Script generation error");
    } finally {
      setGeneratingScript(false);
    }
  }

  async function handleRegenerateScene(sceneId: string) {
    if (!story) return;
    setRegeneratingSceneId(sceneId);
    setError(null);
    try {
      const res = await fetch(`/api/stories/${story.id}/scenes/${sceneId}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Scene regeneration failed");
      setScenes((prev) => prev.map((s) => (s.id === sceneId ? data.scene : s)));
      setStatusMsg(`Scene ${data.scene.scene_number} regenerated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to regenerate scene");
    } finally {
      setRegeneratingSceneId(null);
    }
  }

  async function handleSaveEdits() {
    if (!story) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/stories/${story.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: story.title,
          full_script: story.full_script,
          caption: story.caption,
          hashtags: story.hashtags,
          scenes: scenes.map((s) => ({
            id: s.id,
            duration_sec: Number(s.duration_sec),
            narration_text: s.narration_text,
            subtitle_text: s.subtitle_text,
            visual_prompt: s.visual_prompt,
            camera_movement: s.camera_movement,
            transition_out: s.transition_out,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setStatusMsg("Script and scene edits saved to Supabase.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleQueueRender() {
    if (!story) return;
    setQueueingRender(true);
    setError(null);
    try {
      await handleSaveEdits();
      const res = await fetch("/api/videos/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storyId: story.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to enqueue render");
      router.push("/videos");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Render dispatch failed");
      setQueueingRender(false);
    }
  }

  return (
    <AppShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5">
            <Sparkles className="h-6 w-6 text-cyan-400" />
            AI Cartoon Story & Scene Studio
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Generate learning-weighted story concepts, define persistent characters, edit scene prompts, and dispatch to the cloud 1080×1920 video pipeline.
          </p>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
            {statusMsg}
          </div>
        )}

        {/* Step 1: Creative Parameters & Character Bible */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 p-6 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-5">
            <h2 className="text-base font-semibold text-white">1. Story & Animation Parameters</h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Story Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  {STORY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Animation Style</label>
                <select
                  value={animationStyle}
                  onChange={(e) => setAnimationStyle(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  {ANIMATION_STYLES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Duration ({durationSec}s)
                </label>
                <input
                  type="range"
                  min={15}
                  max={75}
                  step={5}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="w-full accent-violet-500 mt-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Optional Concept Title
                </label>
                <input
                  type="text"
                  value={conceptTitle}
                  onChange={(e) => setConceptTitle(e.target.value)}
                  placeholder="Leave blank for AI to invent from learning memory"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Optional Core Premise / Twist
                </label>
                <input
                  type="text"
                  value={conceptLogline}
                  onChange={(e) => setConceptLogline(e.target.value)}
                  placeholder="e.g., A late-night subway sketch comes alive..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
            </div>

            {/* Character Consistency Bible */}
            <div className="pt-3 border-t border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Persistent Character Bible (Enforced Across Every Scene)
                </span>
                <button
                  type="button"
                  onClick={addCharacter}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Character
                </button>
              </div>

              {characters.map((char, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 relative"
                >
                  <input
                    type="text"
                    placeholder="Character Name"
                    value={char.name}
                    onChange={(e) => {
                      const next = [...characters];
                      next[idx].name = e.target.value;
                      setCharacters(next);
                    }}
                    className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Outfit & Signature Colors"
                      value={char.outfit_colors}
                      onChange={(e) => {
                        const next = [...characters];
                        next[idx].outfit_colors = e.target.value;
                        setCharacters(next);
                      }}
                      className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                    />
                    {characters.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setCharacters(characters.filter((_, i) => i !== idx))}
                        className="p-2 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder="Detailed Visual Appearance (hair, eyes, build)"
                    value={char.appearance}
                    onChange={(e) => {
                      const next = [...characters];
                      next[idx].appearance = e.target.value;
                      setCharacters(next);
                    }}
                    className="sm:col-span-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={loadingIdeas}
                onClick={handleGenerateIdeas}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white disabled:opacity-50"
              >
                {loadingIdeas ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Lightbulb className="h-4 w-4 text-amber-400" />
                )}
                Brainstorm 4 AI Concepts
              </button>

              <button
                type="button"
                disabled={generatingScript}
                onClick={() => handleGenerateFullScript()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-xs font-semibold text-white disabled:opacity-50"
              >
                {generatingScript ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Clapperboard className="h-4 w-4" />
                )}
                Generate Full Script & Scene Prompts
              </button>
            </div>
          </div>

          {/* Brainstormed Ideas Drawer */}
          <div className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-4">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-amber-400" />
              AI Story Concepts
            </h2>

            {ideas.length === 0 ? (
              <p className="text-xs text-slate-400 leading-relaxed">
                Click <strong>Brainstorm 4 AI Concepts</strong> to generate hook-tested story pitches weighted by your account&apos;s self-learning performance database.
              </p>
            ) : (
              <div className="space-y-3">
                {ideas.map((idea, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2"
                  >
                    <div className="text-xs font-bold text-white">{idea.title}</div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">{idea.logline}</p>
                    <div className="text-[11px] text-cyan-300 italic">
                      Hook: &ldquo;{idea.opening_hook_line}&rdquo;
                    </div>
                    <button
                      type="button"
                      disabled={generatingScript}
                      onClick={() => handleGenerateFullScript(idea)}
                      className="w-full py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-[11px] font-semibold text-violet-200"
                    >
                      Write Full Script From This Idea →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Step 2: Editable Script & Scene-by-Scene Storyboard */}
        {story && (
          <div className="p-6 rounded-2xl bg-[#0f1420] border border-slate-800 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <span className="text-[11px] uppercase tracking-wider text-cyan-400 font-bold">
                  Editable Production Blueprint
                </span>
                <input
                  type="text"
                  value={story.title}
                  onChange={(e) => setStory({ ...story, title: e.target.value })}
                  className="block w-full mt-1 text-xl font-bold bg-transparent text-white focus:outline-none border-b border-transparent focus:border-violet-500"
                />
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveEdits}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save Edits
                </button>

                <button
                  type="button"
                  disabled={queueingRender}
                  onClick={handleQueueRender}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-xs font-semibold text-white shadow-lg shadow-emerald-600/20"
                >
                  {queueingRender ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Film className="h-4 w-4" />
                  )}
                  Render 1080×1920 Reel in Cloud
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Full Voiceover Script
                </label>
                <textarea
                  rows={5}
                  value={story.full_script}
                  onChange={(e) => setStory({ ...story, full_script: e.target.value })}
                  className="w-full p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 leading-relaxed"
                />
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Proposed Instagram Caption
                  </label>
                  <textarea
                    rows={3}
                    value={story.caption}
                    onChange={(e) => setStory({ ...story, caption: e.target.value })}
                    className="w-full p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
                  />
                </div>
                <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/25 text-xs text-violet-200">
                  <strong>AI Selection Reasoning:</strong> {story.ai_reasoning}
                </div>
              </div>
            </div>

            {/* Scene Cards */}
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-white">
                Scene-by-Scene Storyboard ({scenes.length} Scenes)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {scenes.map((scene, idx) => (
                  <div
                    key={scene.id}
                    className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-cyan-400">
                        SCENE {scene.scene_number} • {scene.duration_sec}s
                      </span>
                      <button
                        type="button"
                        disabled={regeneratingSceneId === scene.id}
                        onClick={() => handleRegenerateScene(scene.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${
                            regeneratingSceneId === scene.id ? "animate-spin text-cyan-400" : ""
                          }`}
                        />
                        Regenerate Scene
                      </button>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Narration</label>
                      <textarea
                        rows={2}
                        value={scene.narration_text}
                        onChange={(e) => {
                          const next = [...scenes];
                          next[idx].narration_text = e.target.value;
                          setScenes(next);
                        }}
                        className="w-full p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Animation Visual Prompt
                      </label>
                      <textarea
                        rows={3}
                        value={scene.visual_prompt}
                        onChange={(e) => {
                          const next = [...scenes];
                          next[idx].visual_prompt = e.target.value;
                          setScenes(next);
                        }}
                        className="w-full p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
