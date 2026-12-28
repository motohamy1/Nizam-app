import { v } from "convex/values";
import { mutation, action, internalMutation, query } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { Id } from "./_generated/dataModel";

/**
 * Generate a signed upload URL to store audio files directly in Convex storage.
 */
export const generateAudioUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Get signed download URL for an audio storage ID.
 */
export const getAudioUrl = query({
  args: {
    storageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    if (!args.storageId) return null;
    return await ctx.storage.getUrl(args.storageId);
  },
});

async function resolveNoteDoc(ctx: any, noteId: string) {
  try {
    const direct = await ctx.db.get(noteId as Id<"todos">);
    if (direct) return direct;
  } catch (_) {}

  if (typeof noteId === "string") {
    const byLocalId = await ctx.db
      .query("todos")
      .withIndex("by_local_id", (q: any) => q.eq("localId", noteId))
      .first();
    if (byLocalId) return byLocalId;
  }
  return null;
}

/**
 * Attach an uploaded audio storage file and its metadata to a note (todos table).
 */
export const attachAudioToNote = mutation({
  args: {
    noteId: v.union(v.id("todos"), v.string()),
    storageId: v.id("_storage"),
    duration: v.number(),
    mimeType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const existing = await resolveNoteDoc(ctx, args.noteId);
    if (!existing) {
      throw new Error(`Note not found: ${args.noteId}`);
    }

    await ctx.db.patch(existing._id, {
      audioStorageId: args.storageId,
      audioDuration: args.duration,
      audioMimeType: args.mimeType || "audio/m4a",
      audioFileSize: args.fileSize,
      transcriptStatus: "transcribing",
      transcriptError: undefined,
    });

    return { success: true, noteId: existing._id };
  },
});

/**
 * Remove an audio attachment from a note and clean up the storage file.
 */
export const removeAudioFromNote = mutation({
  args: {
    noteId: v.union(v.id("todos"), v.string()),
  },
  handler: async (ctx, args) => {
    const note = await resolveNoteDoc(ctx, args.noteId);
    if (!note) return { success: false };

    if (note.audioStorageId) {
      await ctx.storage.delete(note.audioStorageId);
    }

    await ctx.db.patch(note._id, {
      audioStorageId: undefined,
      audioDuration: undefined,
      audioMimeType: undefined,
      audioFileSize: undefined,
      transcript: undefined,
      transcriptLanguage: undefined,
      transcriptStatus: "none",
      transcriptError: undefined,
    });

    return { success: true };
  },
});

/**
 * Mutation to update the transcript status and content for a note.
 */
export const updateTranscriptStatus = mutation({
  args: {
    noteId: v.union(v.id("todos"), v.string()),
    transcript: v.optional(v.string()),
    transcriptLanguage: v.optional(v.string()),
    status: v.union(
      v.literal("none"),
      v.literal("recording"),
      v.literal("transcribing"),
      v.literal("completed"),
      v.literal("failed")
    ),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const note = await resolveNoteDoc(ctx, args.noteId);
    if (note) {
      await ctx.db.patch(note._id, {
        transcript: args.transcript,
        transcriptLanguage: args.transcriptLanguage,
        transcriptStatus: args.status,
        transcriptError: args.error,
      });
    }
  },
});

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 8192;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    chunks.push(String.fromCharCode.apply(null, Array.from(slice)));
  }
  return btoa(chunks.join(""));
}

function resolveAudioFileMeta(mimeType?: string): { blobType: string; filename: string } {
  const lower = (mimeType || "audio/m4a").toLowerCase();
  if (lower.includes("webm")) {
    return { blobType: "audio/webm", filename: "recording.webm" };
  }
  if (lower.includes("wav")) {
    return { blobType: "audio/wav", filename: "recording.wav" };
  }
  if (lower.includes("mpeg") || lower.includes("mp3")) {
    return { blobType: "audio/mpeg", filename: "recording.mp3" };
  }
  return { blobType: "audio/mp4", filename: "recording.m4a" };
}

export async function transcribeBufferWithGroq(
  audioBuffer: ArrayBuffer,
  groqApiKey: string,
  languageHint?: string,
  mimeType?: string,
  timeoutMs: number = 20000
): Promise<{ transcript: string; detectedLanguage: string }> {
  const whisperModels = ["whisper-large-v3-turbo", "whisper-large-v3"];
  const { blobType, filename } = resolveAudioFileMeta(mimeType);
  let detectedLanguage = languageHint || "en";

  for (const modelName of whisperModels) {
    try {
      const formData = new FormData();
      const audioBlob = new Blob([audioBuffer], { type: blobType });
      formData.append("file", audioBlob, filename);
      formData.append("model", modelName);
      formData.append("response_format", "verbose_json");
      formData.append("temperature", "0");
      formData.append(
        "prompt",
        "Voice dictation in Arabic and English. Transcribe verbatim, seamlessly supporting code-switching, English technical terms, product names, and natural Arabic speech."
      );
      if (languageHint === "ar" || languageHint === "en") {
        formData.append("language", languageHint);
      }

      const groqRes = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqApiKey}`,
        },
        body: formData,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (groqRes.ok) {
        const data = (await groqRes.json()) as any;
        detectedLanguage = data.language || detectedLanguage;
        let transcript = "";
        if (Array.isArray(data.segments) && data.segments.length > 0) {
          const speechSegments = data.segments.filter((s: any) => {
            const noSpeech = typeof s.no_speech_prob === "number" ? s.no_speech_prob : 0;
            const avgLogProb = typeof s.avg_logprob === "number" ? s.avg_logprob : 0;
            if (noSpeech > 0.85) return false;
            if (noSpeech > 0.6 && avgLogProb < -0.9) return false;
            return (s.text || "").trim().length > 0;
          });
          transcript = speechSegments.map((s: any) => s.text.trim()).join(" ").trim();
        } else {
          transcript = (data.text || "").trim();
        }
        if (transcript) {
          return { transcript, detectedLanguage };
        }
      } else {
        console.warn(`Groq STT model ${modelName} failed, trying next:`, await groqRes.text());
      }
    } catch (groqErr) {
      console.warn(`Groq STT model ${modelName} error:`, groqErr);
    }
  }

  return { transcript: "", detectedLanguage };
}

export async function transcribeBufferWithGemini(
  audioBuffer: ArrayBuffer,
  geminiApiKey: string,
  mimeType?: string,
  timeoutMs: number = 20000
): Promise<string> {
  const geminiAudioModels = [
    { name: "gemini-3.5-flash-lite", useThinkingLevel: true },
    { name: "gemini-flash-latest", useThinkingLevel: false },
  ];
  const { blobType } = resolveAudioFileMeta(mimeType);
  const base64Audio = arrayBufferToBase64(audioBuffer);
  const prompt =
    "Transcribe this audio recording verbatim in its original spoken words. Seamlessly preserve both Arabic and English words exactly as spoken (including code-switching, technical terms, and English expressions in Arabic speech). Do not translate. Output ONLY the raw spoken transcription without any intro or commentary.";

  for (const { name: modelName, useThinkingLevel } of geminiAudioModels) {
    try {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${geminiApiKey}`;
      const generationConfig: Record<string, any> = {
        temperature: 0.0,
      };
      if (useThinkingLevel) {
        generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
      }

      const geminiRes = await fetch(geminiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          generationConfig,
          contents: [
            {
              parts: [
                {
                  inlineData: {
                    mimeType: blobType,
                    data: base64Audio,
                  },
                },
                { text: prompt },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (geminiRes.ok) {
        const data = (await geminiRes.json()) as any;
        const candidate = data.candidates?.[0];
        const parts = candidate?.content?.parts;
        let rawText = "";
        if (Array.isArray(parts)) {
          rawText = parts
            .filter((p: any) => !p.thought)
            .map((p: any) => p.text || "")
            .join("")
            .trim();
        } else if (parts?.[0]?.text) {
          rawText = parts[0].text.trim();
        }
        rawText = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
        if (rawText) {
          return rawText;
        }
      } else {
        console.warn(`Gemini STT model ${modelName} failed:`, await geminiRes.text());
      }
    } catch (geminiErr) {
      console.warn(`Gemini STT model ${modelName} error:`, geminiErr);
    }
  }

  return "";
}

export async function transcribeRawAudioBuffer(
  audioBuffer: ArrayBuffer,
  opts?: { languageHint?: string; mimeType?: string }
): Promise<{ transcript: string; detectedLanguage: string }> {
  const groqApiKey = process.env.GROQ_API_KEY;
  const geminiApiKey = process.env.GEMINI_API_KEY;
  let transcript = "";
  let detectedLanguage = opts?.languageHint || "en";

  if (groqApiKey) {
    const groqResult = await transcribeBufferWithGroq(
      audioBuffer,
      groqApiKey,
      opts?.languageHint,
      opts?.mimeType
    );
    transcript = groqResult.transcript;
    detectedLanguage = groqResult.detectedLanguage;
  }

  if (!transcript && geminiApiKey) {
    transcript = await transcribeBufferWithGemini(audioBuffer, geminiApiKey, opts?.mimeType);
  }

  return { transcript, detectedLanguage };
}

/**
 * Transcribes audio via Groq Whisper API (primary) with fallback to Gemini 3.5 Flash-Lite.
 */
export const transcribeAudio = action({
  args: {
    noteId: v.optional(v.union(v.id("todos"), v.string())),
    storageId: v.id("_storage"),
    languageHint: v.optional(v.string()),
    mimeType: v.optional(v.string()),
    skipCleanup: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    try {
      const fileUrl = await ctx.storage.getUrl(args.storageId);
      if (!fileUrl) {
        throw new Error("Could not resolve audio storage URL");
      }

      const audioResponse = await fetch(fileUrl, {
        signal: AbortSignal.timeout(8000),
      });
      if (!audioResponse.ok) {
        throw new Error(`Failed to fetch audio file: ${audioResponse.statusText}`);
      }
      const audioBuffer = await audioResponse.arrayBuffer();

      const groqApiKey = process.env.GROQ_API_KEY;
      const geminiApiKey = process.env.GEMINI_API_KEY;

      let { transcript, detectedLanguage } = await transcribeRawAudioBuffer(audioBuffer, {
        languageHint: args.languageHint,
        mimeType: args.mimeType,
      });

      if (!transcript) {
        transcript =
          "[Audio transcription ready. Add GROQ_API_KEY or GEMINI_API_KEY in Convex dashboard to enable live cloud AI transcription.]";
      } else if (!args.skipCleanup && !transcript.startsWith("[")) {
        // Optimistic write: let the user see raw transcript immediately while cleanup runs
        if (args.noteId && transcript.trim().length >= 25) {
          try {
            await ctx.runMutation(api.audio.updateTranscriptStatus, {
              noteId: args.noteId,
              transcript: transcript.trim(),
              transcriptLanguage: detectedLanguage,
              status: "transcribing",
            });
          } catch {}
        }
        transcript = await organizeAndCleanTranscript(transcript, groqApiKey, geminiApiKey);
      }

      if (args.noteId) {
        try {
          await ctx.runMutation(api.audio.updateTranscriptStatus, {
            noteId: args.noteId,
            transcript: transcript.trim(),
            transcriptLanguage: detectedLanguage,
            status: "completed",
          });
        } catch (saveErr) {
          console.warn("Could not update transcript status on note record:", saveErr);
        }
      }

      return {
        success: true,
        transcript: transcript.trim(),
        detectedLanguage,
      };
    } catch (err: any) {
      console.error("transcribeAudio error:", err);
      if (args.noteId) {
        try {
          await ctx.runMutation(api.audio.updateTranscriptStatus, {
            noteId: args.noteId,
            status: "failed",
            error: err.message || "Failed to transcribe audio",
          });
        } catch {}
      }
      return {
        success: false,
        error: err.message,
      };
    }
  },
});

/**
 * Clean up raw audio transcription using fast models with tight timeouts.
 */
export async function organizeAndCleanTranscript(
  rawTranscript: string,
  groqApiKey?: string,
  geminiApiKey?: string
): Promise<string> {
  if (!rawTranscript || rawTranscript.trim().length < 5) {
    return rawTranscript.trim();
  }

  if (rawTranscript.startsWith("[")) {
    return rawTranscript;
  }

  const systemInstruction = `أنت خبير تدقيق وتنسيق التفريغ الصوتي الاحترافي في تطبيق نظام (Nizam).
مهمتك تنقيح التفريغ الصوتي الخام للمستخدم وفق القواعد التالية بدقة متناهية:
1. النقل الدقيق (As-Is): حافظ على الكلمات والمعنى الأصلي كما نطق به المتحدث تماماً. لا تلخص ولا تغير المعنى ولا تحذف معلومات حقيقية.
2. دعم المزيج بين العربية والإنجليزية (Code-Switching): حافظ على الكلمات والمصطلحات والأسماء الإنجليزية كما هي بحروفها اللاتينية الطبيعية وسط الجمل العربية، دون ترجمتها أو تشويهها.
3. إزالة الحشو والتكرار العفوي: احذف التأتأة والكلمات المتكررة بالخطأ وأصوات الحشو غير المفيدة (مثل: "اممم"، "يعني" عند استخدامها كحشو مفرط، "آآآ"، "uh"، "um"، "ah").
4. التنظيم وعلامات الترقيم: نظم النص في جمل واضحة ومترابطة مع علامات ترقيم صحيحة (نقط، فواصل، علامات استفهام) وبدايات سطور مرتبة.
5. تنبيه حاسم: أخرج النص المفرغ والمنظم فقط مباشرةً بدون أي علامات تنصيص محيطة، وبدون أي وسوم تفكير، وبدون أي عبارات تقديمية مثل "إليك التفريغ المنظم:".`;

  const userPrompt = `قم بتنظيم وتدقيق هذا التفريغ الصوتي الخام مع الحفاظ على الكلمات كما هي والمزيج العربي والإنجليزي:\n\n${rawTranscript}`;

  // 1. Fast Groq models
  if (groqApiKey) {
    const models = ["openai/gpt-oss-20b", "llama-3.1-8b-instant"];
    for (const model of models) {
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
              { role: "user", content: userPrompt },
            ],
            temperature: 0.1,
            max_tokens: 1536,
          }),
          signal: AbortSignal.timeout(4500),
        });

        if (res.ok) {
          const data = (await res.json()) as any;
          const text = data.choices?.[0]?.message?.content?.trim();
          if (text) {
            const cleaned = text
              .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "")
              .replace(/^["']|["']$/g, "")
              .trim();
            if (cleaned) return cleaned;
          }
        }
      } catch (err) {
        console.warn(`Groq transcript cleanup with ${model} failed:`, err);
      }
    }
  }

  // 2. Fast Gemini fallback
  if (geminiApiKey) {
    const geminiModels = [
      { name: "gemini-3.5-flash-lite", useThinkingLevel: true },
      { name: "gemini-flash-latest", useThinkingLevel: false },
    ];
    for (const { name: model, useThinkingLevel } of geminiModels) {
      try {
        const generationConfig: Record<string, any> = {
          temperature: 0.1,
          maxOutputTokens: 1536,
        };
        if (useThinkingLevel) {
          generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
        }
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig,
            }),
            signal: AbortSignal.timeout(4500),
          }
        );

        if (res.ok) {
          const data = (await res.json()) as any;
          const text = data.candidates?.[0]?.content?.parts
            ?.filter((p: any) => !p.thought)
            ?.map((p: any) => p.text || "")
            ?.join("")
            ?.trim();
          if (text) {
            const cleaned = text
              .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "")
              .replace(/^["']|["']$/g, "")
              .trim();
            if (cleaned) return cleaned;
          }
        }
      } catch (err) {
        console.warn(`Gemini transcript cleanup with ${model} failed:`, err);
      }
    }
  }

  return rawTranscript.trim();
}
