
import { z } from "zod";

export const STORY_CATEGORIES = [
  "Emotional Animated Story",
  "Relatable Everyday Situation",
  "Mini Cinematic Adventure",
  "Mystery & Suspense",
  "Funny Animated Situation",
  "Character-Driven Slice of Life",
  "Unexpected Plot Twist",
] as const;

export const ANIMATION_STYLES = [
  "2D Stylized Cinematic (Spider-Verse Inspired)",
  "Warm Hand-Painted Ghibli-Style 2D",
  "Pixar-Inspired 3D Stylized Cartoon",
  "Noir Comic Ink & Neon Cel-Shaded",
  "Cozy Lo-Fi Storybook Illustration",
] as const;

export const HOOK_STYLES = [
  "In-Media-Res Visual Shock",
  "Relatable Confessional Question",
  "Counter-Intuitive Reveal",
  "Ticking-Clock Mystery",
  "Emotional Micro-Moment",
] as const;

export interface CharacterDefinition {
  name: string;
  role: string;
  appearance: string;
  outfit_colors: string;
  personality: string;
}

export interface GeneratedScene {
  scene_number: number;
  duration_sec: number;
  narration_text: string;
  subtitle_text: string;
  visual_prompt: string;
  camera_movement: string;
  transition_out: string;
  sound_cue: string;
}

export interface GeneratedStoryBundle {
  title: string;
  logline: string;
  story_category: string;
  hook_style: string;
  animation_style: string;
  target_duration_sec: number;
  character_bible: CharacterDefinition[];
  full_script: string;
  caption: string;
  hashtags: string[];
  target_audience: string;
  ai_reasoning: string;
  scenes: GeneratedScene[];
  estimated_llm_cost_usd: number;
}

const SceneSchema = z.object({
  scene_number: z.number().int().positive(),
  duration_sec: z.number().min(2).max(15),
  narration_text: z.string().min(5),
  subtitle_text: z.string().min(3),
  visual_prompt: z.string().min(15),
  camera_movement: z.string().default("slow_push_in"),
  transition_out: z.string().default("crossfade"),
  sound_cue: z.string().default("warm cinematic ambient pad"),
});

const StoryBundleSchema = z.object({
  title: z.string().min(3),
  logline: z.string().min(10),
  story_category: z.string(),
  hook_style: z.string(),
  animation_style: z.string(),
  target_duration_sec: z.number().min(15).max(90),
  character_bible: z.array(
    z.object({
      name: z.string(),
      role: z.string(),
      appearance: z.string(),
      outfit_colors: z.string(),
      personality: z.string(),
    })
  ),
  full_script: z.string().min(30),
  caption: z.string().min(10),
  hashtags: z.array(z.string()).min(3),
  target_audience: z.string().min(5),
  ai_reasoning: z.string().min(15),
  scenes: z.array(SceneSchema).min(4).max(14),
});

async function callGeminiJson(
  prompt: string
): Promise<{ parsed: unknown; costUsd: number }> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured in server environment variables."
    );
  }

  const primaryModel =
    process.env.GEMINI_MODEL || "gemini-3-flash-preview";

  const fallbackModel =
    process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite";

  const models = [...new Set([primaryModel, fallbackModel])];

  let lastError = "Unknown Gemini error";

  for (const model of models) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const endpoint =
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: prompt }],
              },
            ],
            generationConfig: {
              temperature: 0.85,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(60000),
        });

        if (!response.ok) {
          const errText = await response.text();

          lastError =
            `Gemini model ${model} returned ${response.status}: ${errText}`;

          const retryable = [
            429,
            500,
            502,
            503,
            504,
          ].includes(response.status);

          // Model unavailable: move to fallback.
          if (response.status === 404) {
            break;
          }

          // Authentication, permission or invalid request errors
          // should not be retried with another model.
          if (!retryable) {
            throw new Error(lastError);
          }

          // Retry temporary failures with increasing delays.
          if (attempt < 3) {
            await new Promise((resolve) =>
              setTimeout(resolve, 1500 * Math.pow(2, attempt - 1))
            );
            continue;
          }

          // All retries exhausted: try next model.
          break;
        }

        const data = await response.json();

        const rawText =
          data?.candidates?.[0]?.content?.parts?.[0]?.text;

        if (!rawText) {
          lastError =
            `Gemini model ${model} returned an empty response.`;
          break;
        }

        let parsed: unknown;

        try {
          parsed = JSON.parse(rawText);
        } catch {
          lastError =
            `Gemini model ${model} returned invalid JSON.`;
          break;
        }

        const inputTokens =
          data?.usageMetadata?.promptTokenCount ?? 900;

        const outputTokens =
          data?.usageMetadata?.candidatesTokenCount ?? 1400;

        const costUsd = Number(
          (
            inputTokens * 0.00000015 +
            outputTokens * 0.0000006
          ).toFixed(5)
        );

        return {
          parsed,
          costUsd,
        };
      } catch (error) {
        lastError =
          error instanceof Error ? error.message : String(error);

        // Do not retry non-transient errors.
        if (
          error instanceof Error &&
          !error.name.includes("Timeout") &&
          !error.message.includes("fetch failed") &&
          !error.message.includes("ECONNRESET") &&
          !error.message.includes("ETIMEDOUT")
        ) {
          throw error;
        }

        if (attempt < 3) {
          await new Promise((resolve) =>
            setTimeout(resolve, 1500 * Math.pow(2, attempt - 1))
          );
        }
      }
    }
  }

  throw new Error(
    `All Gemini models failed. Last error: ${lastError}`
  );
}

export async function generateStoryIdeas(params: {
  category?: string;
  learningContext: Array<{
    story_category: string;
    hook_style: string;
    selection_weight: number;
    winning_patterns: string;
  }>;
  recentTitles: string[];
}): Promise<{
  ideas: Array<{
    title: string;
    logline: string;
    story_category: string;
    hook_style: string;
    opening_hook_line: string;
    target_audience: string;
    why_it_wins: string;
  }>;
  costUsd: number;
}> {
  const prompt = `You are an elite Instagram Reels Creative Director & Animation Showrunner.
Generate 4 original, non-repetitive cinematic cartoon Reel concepts (9:16 vertical storytelling).

HISTORICAL PERFORMANCE & SELF-LEARNING INSIGHTS:
${JSON.stringify(params.learningContext, null, 2)}

AVOID REPEATING THESE RECENT TITLES:
${JSON.stringify(params.recentTitles)}

${params.category ? `PREFERRED CATEGORY: ${params.category}` : "Select diverse high-performing categories weighted by the learning insights above."}

Requirements:
- Each concept must hook viewers inside the first 2.5 seconds.
- Strong emotional arc, visual storytelling, clear climax, and memorable ending.
- Return valid JSON matching:
{
  "ideas": [
    {
      "title": "string",
      "logline": "string",
      "story_category": "string",
      "hook_style": "string",
      "opening_hook_line": "string (exact first 2.5s spoken line)",
      "target_audience": "string",
      "why_it_wins": "string (citing learning weights or audience psychology)"
    }
  ]
}`;

  const { parsed, costUsd } = await callGeminiJson(prompt);

  const schema = z.object({
    ideas: z.array(
      z.object({
        title: z.string(),
        logline: z.string(),
        story_category: z.string(),
        hook_style: z.string(),
        opening_hook_line: z.string(),
        target_audience: z.string(),
        why_it_wins: z.string(),
      })
    ),
  });

  const validated = schema.parse(parsed);

  return {
    ideas: validated.ideas,
    costUsd,
  };
}

export async function generateFullCartoonScript(params: {
  conceptTitle?: string;
  conceptLogline?: string;
  storyCategory: string;
  hookStyle?: string;
  animationStyle: string;
  targetDurationSec: number;
  characters: CharacterDefinition[];
  rejectionFeedback?: string;
  learningSummary: string;
}): Promise<GeneratedStoryBundle> {
  const sceneCount = Math.max(
    5,
    Math.min(10, Math.round(params.targetDurationSec / 5))
  );

  const prompt = `You are a master Animation Director & Instagram Reels Storyteller.
Write a complete, production-ready cinematic cartoon Reel script and scene-by-scene visual storyboard.

SPECIFICATIONS:
- Concept Title: ${params.conceptTitle || "Create an original high-retention story"}
- Logline: ${params.conceptLogline || "Original narrative with an unforgettable twist"}
- Category: ${params.storyCategory}
- Hook Style: ${params.hookStyle || "In-Media-Res Visual Shock"}
- Animation Style: ${params.animationStyle}
- Target Duration: ${params.targetDurationSec} seconds across exactly ${sceneCount} scenes
- Character Bible Seeds: ${JSON.stringify(params.characters)}
- Account Learning Insights: ${params.learningSummary}
${params.rejectionFeedback ? `- MANDATORY REVISION FEEDBACK FROM CREATOR: ${params.rejectionFeedback}` : ""}

CRITICAL PRODUCTION RULES:
1. Scene 1 MUST be an explosive 2.5-3.5 second hook that stops scrolling immediately.
2. Every scene's "visual_prompt" MUST explicitly repeat the character's consistent visual appearance, outfit colors, lighting mood, depth-of-field, and "${params.animationStyle}" art direction in 9:16 vertical framing so image/video models never drift.
3. Sum of scene "duration_sec" values must equal approximately ${params.targetDurationSec} seconds.
4. "subtitle_text" must be punchy, readable on mobile screens (max 12 words per scene).
5. Include an engaging Instagram caption with a call-to-conversation and 8-12 relevant hashtags.

Return ONLY valid JSON matching:
{
  "title": "string",
  "logline": "string",
  "story_category": "${params.storyCategory}",
  "hook_style": "string",
  "animation_style": "${params.animationStyle}",
  "target_duration_sec": ${params.targetDurationSec},
  "character_bible": [
    {
      "name": "string",
      "role": "string",
      "appearance": "string",
      "outfit_colors": "string",
      "personality": "string"
    }
  ],
  "full_script": "string",
  "caption": "string",
  "hashtags": ["#animation", "..."],
  "target_audience": "string",
  "ai_reasoning": "string",
  "scenes": [
    {
      "scene_number": 1,
      "duration_sec": 3.5,
      "narration_text": "string",
      "subtitle_text": "string",
      "visual_prompt": "string",
      "camera_movement": "slow_push_in | pan_right | tilt_up | orbit_reveal | handheld_micro",
      "transition_out": "crossfade | whip_pan | dip_to_black | match_cut",
      "sound_cue": "string"
    }
  ]
}`;

  const { parsed, costUsd } = await callGeminiJson(prompt);

  const validated = StoryBundleSchema.parse(parsed);

  return {
    ...validated,
    estimated_llm_cost_usd: costUsd,
  };
}

export async function regenerateSingleScene(params: {
  storyTitle: string;
  animationStyle: string;
  characterBible: CharacterDefinition[];
  scene: GeneratedScene;
  directorNote?: string;
}): Promise<{ scene: GeneratedScene; costUsd: number }> {
  const prompt = `Regenerate ONLY Scene ${params.scene.scene_number} for the animated Reel "${params.storyTitle}".
Animation Style: ${params.animationStyle}
Character Bible (preserve exact consistency): ${JSON.stringify(params.characterBible)}
Current Scene: ${JSON.stringify(params.scene)}
Director Note: ${params.directorNote || "Make the visual composition more cinematic, dynamic, and emotionally expressive."}

Return valid JSON matching:
{
  "scene_number": ${params.scene.scene_number},
  "duration_sec": ${params.scene.duration_sec},
  "narration_text": "string",
  "subtitle_text": "string",
  "visual_prompt": "string",
  "camera_movement": "string",
  "transition_out": "string",
  "sound_cue": "string"
}`;

  const { parsed, costUsd } = await callGeminiJson(prompt);

  const scene = SceneSchema.parse(parsed);

  return {
    scene,
    costUsd,
  };
}
