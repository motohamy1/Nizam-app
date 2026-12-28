import { v } from "convex/values";
import { action, ActionCtx } from "./_generated/server";
import {
  runSpongyAgent,
  type AgentOrchestrationArgs,
  type AgentOrchestrationResult,
} from "./spongyAgent";

function safeParseJson<T>(raw: string): T | null {
  try {
    const cleaned = raw
      .replace(/```json\s*/gi, "")
      .replace(/```\s*/g, "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim();
    return JSON.parse(cleaned) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export type OrchestrationArgs = AgentOrchestrationArgs;
export type OrchestrationResult = AgentOrchestrationResult;

export async function runSpongyOrchestration(
  ctx: ActionCtx,
  args: OrchestrationArgs,
  preloadedAudioBuffer?: ArrayBuffer | null
): Promise<OrchestrationResult> {
  return await runSpongyAgent(ctx, args, preloadedAudioBuffer);
}

export const orchestrateCapture = action({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    recordedAt: v.number(),
    text: v.optional(v.string()),
    audioStorageId: v.optional(v.id("_storage")),
    audioMimeType: v.optional(v.string()),
    languageHint: v.optional(v.string()),
    localId: v.optional(v.string()),
    timeZoneOffsetMins: v.optional(v.number()),
    previewMode: v.optional(v.boolean()),
    revisingMessageId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<OrchestrationResult> => {
    return await runSpongyOrchestration(ctx, args);
  },
});

export const generateSpaceBlueprint = action({
  args: {
    prompt: v.string(),
    isArabic: v.optional(v.boolean()),
  },
  handler: async (_ctx, args) => {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    const groqApiKey = process.env.GROQ_API_KEY;
    const isAr = Boolean(args.isArabic) || /[\u0600-\u06FF]/.test(args.prompt);

    const systemInstruction = `Return ONLY valid JSON for creating a Space (category), optional Sub-Category, and starter Project inside Nizam.
Shape: {"categoryName":"string","categoryIcon":"Ionicons outline name","categoryColor":"#defef9 | #dbd4fd | #e5f19d | #f6e5c9","subCategoryName":"string","projectName":"string","projectDescription":"string"}.
Match language: ${isAr ? "Arabic (keep technical terms in English)" : "English"}.`;

    if (geminiApiKey) {
      const geminiModels = [
        { name: "gemini-3.8-flash", useThinkingLevel: true },
        { name: "gemini-3.6-flash", useThinkingLevel: true },
        { name: "gemini-flash-latest", useThinkingLevel: false },
      ];
      for (const { name: model, useThinkingLevel } of geminiModels) {
        try {
          const generationConfig: Record<string, any> = {
            temperature: 0.3,
            responseMimeType: "application/json",
          };
          if (useThinkingLevel) {
            generationConfig.thinkingConfig = { thinkingLevel: "low" };
          }
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemInstruction }] },
                contents: [{ role: "user", parts: [{ text: args.prompt }] }],
                generationConfig,
              }),
              signal: AbortSignal.timeout(8000),
            }
          );

          if (res.ok) {
            const data = (await res.json()) as any;
            const raw =
              data.candidates?.[0]?.content?.parts
                ?.filter((p: any) => !p.thought)
                ?.map((p: any) => p.text || "")
                ?.join("") || "";
            const parsed = safeParseJson<{
              categoryName?: string;
              categoryIcon?: string;
              categoryColor?: string;
              subCategoryName?: string;
              projectName?: string;
              projectDescription?: string;
            }>(raw);
            if (parsed?.categoryName) {
              return {
                categoryName: parsed.categoryName,
                categoryIcon: parsed.categoryIcon || "layers-outline",
                categoryColor: parsed.categoryColor || "#defef9",
                subCategoryName: parsed.subCategoryName || "",
                projectName: parsed.projectName || parsed.categoryName,
                projectDescription: parsed.projectDescription || args.prompt,
              };
            }
          }
        } catch (e) {
          console.warn(`generateSpaceBlueprint Gemini ${model} failed:`, e);
        }
      }
    }

    if (groqApiKey) {
      const groqModels = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"];
      for (const model of groqModels) {
        try {
          const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${groqApiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: [
                { role: "system", content: systemInstruction },
                { role: "user", content: args.prompt },
              ],
              temperature: 0.3,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as any;
            const raw = data.choices?.[0]?.message?.content || "";
            const parsed = safeParseJson<{
              categoryName?: string;
              categoryIcon?: string;
              categoryColor?: string;
              subCategoryName?: string;
              projectName?: string;
              projectDescription?: string;
            }>(raw);
            if (parsed?.categoryName) {
              return {
                categoryName: parsed.categoryName,
                categoryIcon: parsed.categoryIcon || "layers-outline",
                categoryColor: parsed.categoryColor || "#defef9",
                subCategoryName: parsed.subCategoryName || "",
                projectName: parsed.projectName || parsed.categoryName,
                projectDescription: parsed.projectDescription || args.prompt,
              };
            }
          }
        } catch (e) {
          console.warn(`generateSpaceBlueprint Groq ${model} failed:`, e);
        }
      }
    }

    const clean = args.prompt.trim().slice(0, 42) || (isAr ? "مساحة جديدة" : "New Space");
    return {
      categoryName: clean,
      categoryIcon: "layers-outline",
      categoryColor: "#defef9",
      subCategoryName: isAr ? "المهام الرئيسية" : "Core Track",
      projectName: clean,
      projectDescription: args.prompt.trim(),
    };
  },
});
