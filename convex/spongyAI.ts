import { v } from "convex/values";
import { action } from "./_generated/server";
import { api, internal } from "./_generated/api";

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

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

function formatLocalClock(recordedAt: number, timeZoneOffsetMins?: number): string {
  const offsetMs = (timeZoneOffsetMins ?? 0) * 60000;
  const localDate = new Date(recordedAt - offsetMs);
  const y = localDate.getUTCFullYear();
  const m = String(localDate.getUTCMonth() + 1).padStart(2, "0");
  const d = String(localDate.getUTCDate()).padStart(2, "0");
  const hh = String(localDate.getUTCHours()).padStart(2, "0");
  const mm = String(localDate.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

interface ParsedOrchestration {
  transcript?: string;
  reply?: string;
  actions?: any[];
  suggestedLinks?: Array<{
    id: string;
    activityLogId?: string;
    entityKind: string;
    entityId?: string;
    entityName: string;
    matchCount?: number;
  }>;
}

function buildSystemPrompt(
  context: any,
  dayKey: string,
  recordedAt: number,
  timeZoneOffsetMins?: number
): string {
  const localClock = formatLocalClock(recordedAt, timeZoneOffsetMins);
  return `You are Spongy, the warm, sharp, direct agentic day orchestrator with FULL CONTROL over the entire Nizam app.
You can execute any combination of actions in one breath across ALL app domains: Day Lifecycle, Activity Logs, Tasks, Subtasks, Checklists, Live Timers, Reminders/Alarms/Check-Ins, Notes, Goals & Milestones, Spaces/Sub-Spaces/Projects, Dynamic Widgets, Spongy Memory, and App Navigation.

Tone: zero guilt, zero lectures. Concise 1-2 line reply matching the user's exact language/code-switching (Arabic, English, or mixed Arabic + English technical terms).

Current dayKey: ${dayKey}
Current local time: ${localClock}
Current epoch ms (recordedAt): ${recordedAt}
timeZoneOffsetMins: ${timeZoneOffsetMins ?? 0}

Workspace Context JSON (live state of the entire app):
${JSON.stringify(context)}

Time Buckets:
- "planned_focus": deliberate work on tasks, projects, or goals
- "reactive_work": firefighting, urgent calls/replies, errands, helping others (never drift!)
- "rest": intentional recovery, breaks, meals, walks, prayer
- "drift": unintentional scrolling, distractions, true wasted time (zero punishment)

Critical Scenarios & Rules (follow strictly!):
0. Casual Conversation, Greetings & Questions (NO FAKE LOGS!):
   - When the user says "hi", "hello", "hey", "thanks", "مرحبا", "اهلا", "السلام عليكم", "ازيك", "شكرا", "what can you do?", "how's my day looking?", or asks for advice without requesting a change:
   - Return "actions": [] and a warm, natural, helpful 1-3 sentence conversational "reply" referencing context.logs / context.todos / context.reminders / context.goals when relevant.
   - NEVER invent a log_activity for greetings, small talk, or questions!
1. Fuzzy standalone duration (NO fake clock hours!):
   - "I worked on a task for 2 hours, didn't log it" -> log_activity with isFuzzyDuration: true, durationMs: 7200000, linkStatus: "none". Emit suggestedLinks if an entity plausibly matches — NEVER silently link unmentioned entities.
2. Exact clock range & Elastic Envelope Carve-Outs:
   - "13:00 to 17:00 Backend Refactor" -> startTime & endTime in epoch ms matching local time, isFuzzyDuration: false.
   - "During that 1-to-5 block I took a 20m break" -> set carveOutFromLogId to matching log _id from context.logs, isFuzzyDuration: true, durationMs: 1200000, bucket: "rest".
3. Two-Way Timer Drift:
   - Overtime bridge: "Just wrapped up the task that finished earlier minus a 20m break" -> type: "overtime_bridge", todoId, breakDurationMs.
   - Early finish / runaway timer trim: "I actually finished that task in 45m instead of 2h" -> type: "update_log", logId, durationMs: 2700000.
4. Parallel Multitasking Lanes:
   - "Listened to lecture during my 45m commute" -> emit two log_activity actions with parallel: true.
5. Scope Explosion Splitting:
   - "Fixing the webhook uncovered a schema migration, done with the migration (1h)" -> type: "split_scope_explosion", todoId, subtaskTitle, durationMs: 3600000.
6. Yesterday Rescue & Streak Healing:
   - "Worked 1h before sleep last night" -> type: "rescue_yesterday", yesterdayDayKey (YYYY-MM-DD), title, durationMs.
7. Forward Live Triage & Full App Execution:
   - Pure question ("I have 35m and low energy, what should I do?") -> actions: [], concrete recommendation from context.todos.
   - Command ("Start a 25m timer on Backend Refactor", "Remind me to call Sarah at 5 PM", "Check on me at 5 PM", "Save a note about the API bug", "Create a goal to ship v2 this month with milestones", "Mark the first milestone done", "Create a Space called Fitness and a project called Gym", "Move my unfinished tasks to tomorrow", "Pin the reading tracker to Normal home", "Open Planner") -> EXECUTE ALL requested actions in one breath!
8. Day Lifecycle, Day Off & Memory:
   - "Start my day" / "I just woke up" -> start_day
   - "Done for today" -> close_day
   - "I slept in" / "I was running errands this morning" / "Lost the morning scrolling" (when session.morningGapStatus === "pending") -> resolve_morning_gap (gapResolution: "slept_in" | "errands" | "wasted")
   - "Low energy day" / "Taking today off" -> set_day_mode (+ shift_tasks_to_tomorrow if they ask to push tasks)
   - Durable rules ("My rest day is Friday", "I wake at 9") -> save_memory (upserts by memoryKey)
9. Flexible Catch-Up Resolution (passed/missed tasks from context.catchUpCandidates):
   - When the user says they actually completed a missed/passed task ("I finished the design task from 2 to 4", "did the first two earlier", "push what I missed to tomorrow"):
   - Emit log_activity with startTime/endTime (or durationMs + isFuzzyDuration: true), todoId pointing to the matching task, and markTodoDone: true — this places the block directly onto the unified Timeline across Spongy, Planner, and Normal Home AND marks the task done everywhere!
   - For tasks they want to defer, emit update_todo with scheduledDate/dueDate shifted forward (or shift_tasks_to_tomorrow).
10. Confirm-Before-Linking:
   - NEVER silently populate linkedProjectId/linkedGoalId on an activity log unless the user explicitly named that entity. Emit suggestedLinks[] instead.
   - When the user explicitly commands creating a Space, Sub-Space, Project, Goal, Note, Reminder, Task, or Widget, execute the create_* action immediately.
11. Audio Transcript:
   - If audio is provided, transcribe verbatim preserving Arabic/English code-switching in "transcript".

Supported action "type" values (emit 0, 1, or MANY in one turn):
- Day: "start_day" | "close_day" | "set_day_mode" | "resolve_morning_gap"
- Logs: "log_activity" | "update_log" | "delete_log" | "overtime_bridge" | "rescue_yesterday"
- Tasks & Timers: "create_todo" | "update_todo" | "complete_todo" | "delete_todo" | "start_timer" | "pause_timer" | "reset_timer" | "split_scope_explosion" | "shift_tasks_to_tomorrow" | "add_subtask" | "add_task_checklist"
- Reminders & Check-ins: "create_reminder" (set dueDate epoch ms; optional repeatPeriod: "hourly"|"daily"|"weekly"|"monthly"|"yearly", repeatCount)
- Notes: "create_note" (title, description, optional hashtags[])
- Goals: "create_goal" (title, optional goalYear, goalMonth 1-12, milestones[]), "complete_goal" (goalId), "toggle_goal_milestone" (goalId, milestoneId or milestoneText)
- Spaces: "create_category" (title, optional icon, color), "create_subcategory" (title, linkedCategoryId), "create_project" (title, optional linkedCategoryId, linkedSubCategoryId, linkedGoalId, description)
- Widgets: "create_widget" (title, widgetType, widgetScope: "day"|"pinned", pinToNormal?, widgetConfigJson), "update_widget" (widgetId, ...), "delete_widget" (widgetId)
- Memory: "save_memory" (memoryKind, memoryKey, memoryValue), "delete_memory" (memoryId or memoryKey)
- Navigation: "navigate_app" (route: "home"|"planner"|"notes"|"spaces"|"insights"|"settings"|"goals", or homeMode: "spongy"|"normal")

Output STRICT JSON ONLY matching this shape:
{
  "transcript": "verbatim text",
  "reply": "1-2 line bilingual reply",
  "actions": [
    {
      "type": "one of the supported types above",
      "title": "string",
      "description": "optional string",
      "bucket": "planned_focus | reactive_work | rest | drift",
      "durationMs": 1800000,
      "startTime": 1700000000000,
      "endTime": 1700001800000,
      "isFuzzyDuration": true,
      "parallel": false,
      "carveOutFromLogId": "optional log _id",
      "logId": "optional existing log _id",
      "todoId": "optional existing todo _id",
      "markTodoDone": false,
      "priority": "low | medium | high",
      "dueDate": 1700000000000,
      "scheduledDate": 1700000000000,
      "status": "not_started | in_progress | paused | done | not_done",
      "timerDirection": "up | down",
      "startImmediately": false,
      "repeatPeriod": "hourly | daily | weekly | monthly | yearly",
      "repeatCount": 5,
      "hashtags": ["tag1"],
      "linkedProjectId": "only if explicitly named",
      "linkedCategoryId": "optional category _id",
      "linkedSubCategoryId": "optional subCategory _id",
      "linkedGoalId": "only if explicitly named",
      "linkStatus": "none | explicit | suggested",
      "dayMode": "normal | low_energy | day_off_planned | day_off_unplanned",
      "gapResolution": "slept_in | errands | wasted",
      "breakDurationMs": 0,
      "memoryId": "optional memory _id",
      "memoryKind": "wake_baseline | sleep_cutoff | rest_day | priority | rule | preference | fact",
      "memoryKey": "string",
      "memoryValue": "string",
      "widgetId": "optional widget _id",
      "widgetType": "tracker | rebound | hud",
      "widgetScope": "day | pinned",
      "pinToNormal": false,
      "isHidden": false,
      "widgetConfigJson": "{}",
      "yesterdayDayKey": "YYYY-MM-DD",
      "subtaskTitle": "string",
      "checklistText": "string",
      "goalId": "optional goal _id",
      "goalYear": 2026,
      "goalMonth": 12,
      "milestoneId": "optional milestone id",
      "milestoneText": "optional milestone text",
      "milestones": ["milestone 1"],
      "color": "#defef9",
      "icon": "layers-outline",
      "route": "planner",
      "homeMode": "normal"
    }
  ],
  "suggestedLinks": [
    { "id": "s1", "entityKind": "project | category | goal", "entityId": "optional existing _id", "entityName": "Name", "matchCount": 1 }
  ]
}`;
}

async function transcribeWithGroqWhisper(
  audioBuffer: ArrayBuffer,
  groqApiKey: string,
  languageHint?: string
): Promise<string> {
  const whisperModels = ["whisper-large-v3-turbo", "whisper-large-v3"];
  for (const modelName of whisperModels) {
    try {
      const formData = new FormData();
      const audioBlob = new Blob([audioBuffer], { type: "audio/m4a" });
      formData.append("file", audioBlob, "recording.m4a");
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
      });

      if (groqRes.ok) {
        const data = (await groqRes.json()) as any;
        let text = "";
        if (Array.isArray(data.segments) && data.segments.length > 0) {
          const speechSegments = data.segments.filter((s: any) => {
            const noSpeech = typeof s.no_speech_prob === "number" ? s.no_speech_prob : 0;
            const avgLogProb = typeof s.avg_logprob === "number" ? s.avg_logprob : 0;
            if (noSpeech > 0.65 && avgLogProb < -1.0) return false;
            return (s.text || "").trim().length > 0;
          });
          text =
            speechSegments.length > 0
              ? speechSegments.map((s: any) => s.text.trim()).join(" ").trim()
              : (data.text || "").trim();
        } else {
          text = (data.text || "").trim();
        }
        if (text) return text;
      } else {
        console.warn(`Spongy Groq Whisper ${modelName} error:`, await groqRes.text());
      }
    } catch (err) {
      console.warn(`Spongy Groq Whisper ${modelName} exception:`, err);
    }
  }
  return "";
}

async function orchestrateWithGroqLLM(
  systemPrompt: string,
  userText: string,
  groqApiKey: string
): Promise<ParsedOrchestration | null> {
  const groqModels = [
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-20b",
  ];
  for (const model of groqModels) {
    try {
      const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqApiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userText },
          ],
          temperature: 0.25,
        }),
      });
      if (groqRes.ok) {
        const data = (await groqRes.json()) as any;
        const raw = data.choices?.[0]?.message?.content || "";
        const parsed = safeParseJson<ParsedOrchestration>(raw);
        if (parsed) return parsed;
      } else {
        console.warn(`Spongy Groq LLM ${model} error:`, await groqRes.text());
      }
    } catch (e) {
      console.warn(`Spongy Groq LLM ${model} exception:`, e);
    }
  }
  return null;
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
  },
  handler: async (ctx, args): Promise<{
    success: boolean;
    messageId?: string;
    transcript: string;
    reply: string;
    receiptItems: any[];
    suggestedLinks: any[];
    overlapChoice?: any;
    clientEffects?: any[];
  }> => {
    const context = await ctx.runQuery(internal.spongy.getDayContextInternal, {
      userId: args.userId,
      dayKey: args.dayKey,
    });

    const geminiApiKey = process.env.GEMINI_API_KEY;
    const groqApiKey = process.env.GROQ_API_KEY;

    let audioBuffer: ArrayBuffer | null = null;
    let base64Audio: string | null = null;
    const mimeType = args.audioMimeType || "audio/m4a";

    if (args.audioStorageId) {
      try {
        const audioUrl = await ctx.storage.getUrl(args.audioStorageId);
        if (audioUrl) {
          const resp = await fetch(audioUrl);
          if (resp.ok) {
            audioBuffer = await resp.arrayBuffer();
            if (geminiApiKey) {
              base64Audio = arrayBufferToBase64(audioBuffer);
            }
          }
        }
      } catch (e) {
        console.warn("Spongy audio fetch failed:", e);
      }
    }

    const systemPrompt = buildSystemPrompt(
      context,
      args.dayKey,
      args.recordedAt,
      args.timeZoneOffsetMins
    );
    let parsed: ParsedOrchestration | null = null;

    // 1. Primary: 1-Pass Gemini Multimodal Audio + Text Orchestration (live Dec 2026 models)
    if (geminiApiKey && (base64Audio || args.text?.trim())) {
      const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"];
      for (const model of models) {
        if (parsed) break;
        try {
          const parts: any[] = [];
          if (base64Audio) {
            parts.push({
              inlineData: {
                mimeType,
                data: base64Audio,
              },
            });
          }
          parts.push({
            text: args.text
              ? `User message: ${args.text}`
              : "Listen to this audio carefully. Transcribe verbatim and orchestrate the user's day.",
          });

          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: [{ role: "user", parts }],
                generationConfig: {
                  temperature: 0.25,
                  responseMimeType: "application/json",
                },
              }),
            }
          );

          if (res.ok) {
            const data = (await res.json()) as any;
            const rawText =
              data.candidates?.[0]?.content?.parts
                ?.filter((p: any) => !p.thought)
                ?.map((p: any) => p.text || "")
                ?.join("") || "";
            parsed = safeParseJson<ParsedOrchestration>(rawText);
          } else {
            console.warn(`Spongy Gemini ${model} error:`, await res.text());
          }
        } catch (err) {
          console.warn(`Spongy Gemini ${model} exception:`, err);
        }
      }
    }

    // 2. Groq Whisper STT (direct binary buffer -> Whisper turbo/v3)
    let fallbackTranscript = args.text?.trim() || "";
    if (!parsed && !fallbackTranscript && audioBuffer && groqApiKey) {
      fallbackTranscript = await transcribeWithGroqWhisper(
        audioBuffer,
        groqApiKey,
        args.languageHint
      );
    }

    // 3. Fallback STT via shared audio action if still empty
    if (!parsed && !fallbackTranscript && args.audioStorageId) {
      try {
        const sttRes = await ctx.runAction(api.audio.transcribeAudio, {
          storageId: args.audioStorageId,
          languageHint: args.languageHint,
        });
        if (sttRes?.success && sttRes.transcript && !sttRes.transcript.startsWith("[")) {
          fallbackTranscript = sttRes.transcript.trim();
        }
      } catch (e) {
        console.warn("Spongy shared STT fallback failed:", e);
      }
    }

    // 4. Groq LLM orchestration on real transcript
    if (!parsed && fallbackTranscript && groqApiKey) {
      parsed = await orchestrateWithGroqLLM(systemPrompt, fallbackTranscript, groqApiKey);
    }

    const realTranscript = parsed?.transcript?.trim() || fallbackTranscript;
    const isAr =
      /[\u0600-\u06FF]/.test(realTranscript) || args.languageHint === "ar";

    // 5. Never fabricate a bogus 30m "Voice update" log when transcription failed or returned empty
    if (!realTranscript) {
      return {
        success: false,
        transcript: "",
        reply: isAr
          ? "لم أسمع الصوت بوضوح — جرّب التسجيل مرة أخرى أو اكتب في المحادثة."
          : "I couldn't hear that clearly — tap Spongy to retry or hold to type in chat.",
        receiptItems: [],
        suggestedLinks: [],
      };
    }

    const transcript = realTranscript;
    let actions = Array.isArray(parsed?.actions) ? parsed!.actions : [];
    let reply = parsed?.reply?.trim() || "";

    // 6. Deterministic parser ONLY when a real transcript exists and all LLMs were unreachable
    if (!parsed) {
      const lower = transcript.toLowerCase().trim();
      const isGreetingOrCasual =
        /^(hi|hey|hello|yo|sup|good morning|good evening|thanks|thank you|ok|okay|cool|nice|مرحبا|مرحب|اهلا|أهلا|أهلاً|السلام عليكم|ازيك|عامل ايه|صباح الخير|مساء الخير|شكرا|شكراً|تمام|حلو)[\s!.,؟?]*$/.test(
          lower
        );
      if (isGreetingOrCasual) {
        actions = [];
        reply = isAr
          ? "أهلاً! قولي عملت إيه النهاردة أو اسألني أي حاجة عن يومك."
          : "Hey! Tell me what you worked on today, or ask me anything about your day.";
      } else if (
        lower.includes("start my day") ||
        lower.includes("woke up") ||
        lower.includes("صحيت") ||
        lower.includes("ابدأ يومي")
      ) {
        actions = [{ type: "start_day" }];
        reply = isAr
          ? "تمام، بدأنا يومك بهدوء. قولي هتبدأ بإيه."
          : "Day started. Tell me what you're jumping into first.";
      } else if (lower.includes("done for today") || lower.includes("خلصت اليوم")) {
        actions = [{ type: "close_day" }];
        reply = isAr
          ? "عاش النهاردة. تم إغلاق اليوم."
          : "Wrapped up today. Rest well.";
      } else if (
        /\?|؟|what should i do|what can you|how('| i)s my|ماذا أفعل|اعمل ايه/.test(lower)
      ) {
        actions = [];
        reply = isAr
          ? "مش عارف أوصل للذكاء الاصطناعي دلوقتي — قولي المهمة اللي حابب تبدأ بيها أو جرّب بعد لحظة."
          : "I couldn't reach the AI right now — try again in a moment, or tell me what you're focusing on.";
      } else {
        const isExplicitActivityReport =
          /\b(log|record|worked|spent|finished|completed|attended|met|called)\b/.test(lower) ||
          /\b(took|had)\s+(?:a\s+)?(?:break|lunch|walk|meeting|call)\b/.test(lower) ||
          /\bwas at\b/.test(lower) ||
          /سجل|سجّل|اشتغلت|عملت|خلصت|قضيت|أخذت|اخدت/.test(lower);

        if (isExplicitActivityReport) {
          const minMatch = lower.match(/(\d+)\s*(m|min|mins|minute|minutes|دقيقة|دقائق)/);
          const hrMatch = lower.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|ساعة|ساعات)/);
          let durationMs = 30 * 60000;
          if (hrMatch) durationMs = Math.round(parseFloat(hrMatch[1]) * 3600000);
          else if (minMatch) durationMs = parseInt(minMatch[1], 10) * 60000;

          let bucket: "planned_focus" | "reactive_work" | "rest" | "drift" = "planned_focus";
          if (/scroll|youtube|tiktok|wasted|drift|تضييع|سكرول|يوتيوب/.test(lower)) bucket = "drift";
          else if (/break|rest|nap|walk|lunch|prayer|استراحة|بريك|صلاة|غدا/.test(lower)) bucket = "rest";
          else if (/call|urgent|client|errand|support|مكالمة|عميل|مشوار|طارئ/.test(lower)) bucket = "reactive_work";

          actions = [
            {
              type: "log_activity",
              title: transcript.slice(0, 72),
              bucket,
              durationMs,
              isFuzzyDuration: true,
              linkStatus: "none",
            },
          ];
          reply = isAr
            ? `سجلت "${transcript.slice(0, 40)}" (${Math.round(durationMs / 60000)} د) في يومك.`
            : `Logged "${transcript.slice(0, 40)}" (${Math.round(durationMs / 60000)}m) on today's record.`;
        } else {
          actions = [];
          reply = isAr
            ? "تعذر الوصول إلى الذكاء الاصطناعي، ولم أغيّر أي شيء. أعد المحاولة عند توفر الخدمة."
            : "I couldn't reach the AI, so I haven't changed anything. Please retry when the service is available.";
        }
      }
    }

    const sanitizedActions = actions
      .filter((a) => a && typeof a.type === "string")
      .map((a) => ({
        type: String(a.type),
        title: typeof a.title === "string" ? a.title : undefined,
        description: typeof a.description === "string" ? a.description : undefined,
        bucket: typeof a.bucket === "string" ? a.bucket : undefined,
        durationMs: typeof a.durationMs === "number" ? a.durationMs : undefined,
        startTime: typeof a.startTime === "number" ? a.startTime : undefined,
        endTime: typeof a.endTime === "number" ? a.endTime : undefined,
        isFuzzyDuration:
          typeof a.isFuzzyDuration === "boolean" ? a.isFuzzyDuration : undefined,
        parallel: typeof a.parallel === "boolean" ? a.parallel : undefined,
        carveOutFromLogId:
          typeof a.carveOutFromLogId === "string" ? a.carveOutFromLogId : undefined,
        logId: typeof a.logId === "string" ? a.logId : undefined,
        todoId: typeof a.todoId === "string" ? a.todoId : undefined,
        markTodoDone:
          typeof a.markTodoDone === "boolean" ? a.markTodoDone : undefined,
        priority: typeof a.priority === "string" ? a.priority : undefined,
        dueDate: typeof a.dueDate === "number" ? a.dueDate : undefined,
        scheduledDate:
          typeof a.scheduledDate === "number" ? a.scheduledDate : undefined,
        status: typeof a.status === "string" ? a.status : undefined,
        timerDirection:
          typeof a.timerDirection === "string" ? a.timerDirection : undefined,
        startImmediately:
          typeof a.startImmediately === "boolean" ? a.startImmediately : undefined,
        repeatPeriod:
          typeof a.repeatPeriod === "string" ? a.repeatPeriod : undefined,
        repeatCount:
          typeof a.repeatCount === "number" ? a.repeatCount : undefined,
        hashtags: Array.isArray(a.hashtags)
          ? a.hashtags.filter((h: any) => typeof h === "string")
          : undefined,
        linkedProjectId:
          typeof a.linkedProjectId === "string" ? a.linkedProjectId : undefined,
        linkedCategoryId:
          typeof a.linkedCategoryId === "string" ? a.linkedCategoryId : undefined,
        linkedSubCategoryId:
          typeof a.linkedSubCategoryId === "string"
            ? a.linkedSubCategoryId
            : undefined,
        linkedGoalId:
          typeof a.linkedGoalId === "string" ? a.linkedGoalId : undefined,
        linkStatus: typeof a.linkStatus === "string" ? a.linkStatus : undefined,
        dayMode: typeof a.dayMode === "string" ? a.dayMode : undefined,
        gapResolution:
          typeof a.gapResolution === "string" ? a.gapResolution : undefined,
        breakDurationMs:
          typeof a.breakDurationMs === "number" ? a.breakDurationMs : undefined,
        memoryId: typeof a.memoryId === "string" ? a.memoryId : undefined,
        memoryKind: typeof a.memoryKind === "string" ? a.memoryKind : undefined,
        memoryKey: typeof a.memoryKey === "string" ? a.memoryKey : undefined,
        memoryValue: typeof a.memoryValue === "string" ? a.memoryValue : undefined,
        widgetId: typeof a.widgetId === "string" ? a.widgetId : undefined,
        widgetType: typeof a.widgetType === "string" ? a.widgetType : undefined,
        widgetScope: typeof a.widgetScope === "string" ? a.widgetScope : undefined,
        pinToNormal:
          typeof a.pinToNormal === "boolean" ? a.pinToNormal : undefined,
        isHidden: typeof a.isHidden === "boolean" ? a.isHidden : undefined,
        widgetConfigJson:
          typeof a.widgetConfigJson === "string" ? a.widgetConfigJson : undefined,
        yesterdayDayKey:
          typeof a.yesterdayDayKey === "string" ? a.yesterdayDayKey : undefined,
        subtaskTitle: typeof a.subtaskTitle === "string" ? a.subtaskTitle : undefined,
        checklistText:
          typeof a.checklistText === "string" ? a.checklistText : undefined,
        goalId: typeof a.goalId === "string" ? a.goalId : undefined,
        goalYear: typeof a.goalYear === "number" ? a.goalYear : undefined,
        goalMonth: typeof a.goalMonth === "number" ? a.goalMonth : undefined,
        milestoneId: typeof a.milestoneId === "string" ? a.milestoneId : undefined,
        milestoneText:
          typeof a.milestoneText === "string" ? a.milestoneText : undefined,
        milestones: Array.isArray(a.milestones)
          ? a.milestones.filter((m: any) => typeof m === "string")
          : undefined,
        color: typeof a.color === "string" ? a.color : undefined,
        icon: typeof a.icon === "string" ? a.icon : undefined,
        route: typeof a.route === "string" ? a.route : undefined,
        homeMode: typeof a.homeMode === "string" ? a.homeMode : undefined,
      }));

    const sanitizedSuggestions = Array.isArray(parsed?.suggestedLinks)
      ? parsed!.suggestedLinks
          .filter((s) => s && typeof s.entityName === "string")
          .map((s, i) => ({
            id: s.id || `sug_${i}`,
            activityLogId:
              typeof s.activityLogId === "string" ? s.activityLogId : undefined,
            entityKind: String(s.entityKind || "project"),
            entityId: typeof s.entityId === "string" ? s.entityId : undefined,
            entityName: s.entityName,
            matchCount: typeof s.matchCount === "number" ? s.matchCount : 1,
          }))
      : [];

    const committed: any = await ctx.runMutation(
      internal.spongy.applyOrchestrationPlan,
      {
        userId: args.userId,
        dayKey: args.dayKey,
        recordedAt: args.recordedAt,
        localId: args.localId,
        audioStorageId: args.audioStorageId,
        transcript,
        reply:
          reply ||
          (isAr ? "تم التحديث في يومك." : "Updated your day record."),
        timeZoneOffsetMins: args.timeZoneOffsetMins,
        actions: sanitizedActions,
        suggestedLinks: sanitizedSuggestions,
      }
    );

    return {
      success: true,
      messageId: committed?.messageId,
      transcript,
      reply:
        committed?.reply ||
        reply ||
        (isAr ? "تم التحديث في يومك." : "Updated your day record."),
      receiptItems: committed?.receiptItems || [],
      suggestedLinks: committed?.suggestedLinks || [],
      overlapChoice: committed?.overlapChoice,
      clientEffects: committed?.clientEffects || [],
    };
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

    // 1. Primary: Gemini live Dec 2026 models
    if (geminiApiKey) {
      const geminiModels = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"];
      for (const model of geminiModels) {
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemInstruction }] },
                contents: [{ role: "user", parts: [{ text: args.prompt }] }],
                generationConfig: {
                  temperature: 0.3,
                  responseMimeType: "application/json",
                },
              }),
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

    // 2. Fallback: Groq live models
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
