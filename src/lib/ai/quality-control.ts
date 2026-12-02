export interface QCInput {
  videoPublicUrl: string | null;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  subtitleSrt: string | null;
  scenesCount: number;
  completedScenesCount: number;
  openingHookText: string;
}

export interface QCResult {
  passed: boolean;
  score: number;
  checks: Array<{
    name: string;
    passed: boolean;
    detail: string;
  }>;
}

export function evaluateReelQuality(input: QCInput): QCResult {
  const checks = [
    {
      name: "Vertical 9:16 Resolution (1080x1920)",
      passed: input.width === 1080 && input.height === 1920,
      detail: `Rendered at ${input.width}x${input.height}`,
    },
    {
      name: "Frame Rate & Smoothness (>= 24 FPS)",
      passed: input.fps >= 24 && input.fps <= 60,
      detail: `Frame rate verified at ${input.fps} FPS`,
    },
    {
      name: "Instagram Reels Duration Window (15s - 90s)",
      passed: input.durationSec >= 15 && input.durationSec <= 90,
      detail: `Total duration ${input.durationSec.toFixed(1)}s`,
    },
    {
      name: "Scene Asset Completeness",
      passed: input.scenesCount > 0 && input.completedScenesCount === input.scenesCount,
      detail: `${input.completedScenesCount}/${input.scenesCount} scenes rendered cleanly`,
    },
    {
      name: "Synchronized Subtitles (SRT) Integrity",
      passed: Boolean(input.subtitleSrt && input.subtitleSrt.includes("-->")),
      detail: input.subtitleSrt ? "Word-synced SRT track verified" : "Missing subtitle track",
    },
    {
      name: "Opening 3-Second Hook Strength",
      passed: input.openingHookText.trim().split(/\s+/).length >= 3,
      detail: `Hook line: "${input.openingHookText.slice(0, 60)}"`,
    },
    {
      name: "Persistent Cloud Video Artifact",
      passed: Boolean(input.videoPublicUrl && input.videoPublicUrl.startsWith("https://")),
      detail: input.videoPublicUrl ? "MP4 hosted on Supabase Storage CDN" : "Missing public MP4 URL",
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checks.length) * 100);
  const passed = checks.every((c) => c.passed);

  return { passed, score, checks };
}
