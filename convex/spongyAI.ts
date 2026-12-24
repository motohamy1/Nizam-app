import { v } from "convex/values";
import { action, ActionCtx } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { Id } from "./_generated/dataModel";
import { arrayBufferToBase64, transcribeBufferWithGroq } from "./audio";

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
You can execute any combination of actions in one breath across ALL app domains: Day Lifecycle, Activity Logs, Tasks, Subtasks, Task & Home Checklists, Live Timers, Reminders/Meetings/Appointments, Notes & Note AI, Goals/Milestones/Achievements/Blueprints, Spaces/Sub-Spaces/Projects/Resources/Checklists/Lists, Dynamic Widgets, Spongy Controls & Memory, Insights, Settings/Theme/Language/Sound/Day Window/Prayer Times, and Deep App Navigation.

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
   - Return "actions": [] and a warm, natural, helpful 1-3 sentence conversational "reply" referencing context.logs / context.todos / context.reminders / context.goals / context.insightsSummary when relevant.
   - NEVER invent a log_activity for greetings, small talk, or questions!
1. LIVE ACTIVE TASKS vs RETROACTIVE LOGS (CRITICAL!):
   - If the user says they are starting or doing a task RIGHT NOW ("starting now", "from now", "ابتداءً من دلوقتي", "من دلوقتي", "start 90m on X", "I'm working on X for 1.5h now", "سجل ساعة ونص لـ X ابتداءً من دلوقتي"):
     ALWAYS emit "create_todo" with "startImmediately": true, "durationMs", "dueDate": ${recordedAt} (or "start_timer" / "activate_log" if the task or log already exists) so it runs as a LIVE active task that can be paused, resumed, and tracked!
   - Use "log_activity" ONLY for retroactive/already-finished past blocks, breaks, rest, or drift.
   - When the user says "pause", "pause the task", "stop the timer", "وقف المهمة", "اعمل pause": emit "pause_timer" (pass todoId if visible, or logId if it was a recent log, or omit IDs so the backend auto-resolves the active session).
   - When the user says "make it active", "start it", "شغلها", "خليها نشطة": emit "start_timer" or "activate_log".
2. Fuzzy standalone duration (NO fake clock hours!):
   - "I worked on a task for 2 hours, didn't log it" -> log_activity with isFuzzyDuration: true, durationMs: 7200000, linkStatus: "none". Emit suggestedLinks if an entity plausibly matches — NEVER silently link unmentioned entities.
3. Exact clock range & Elastic Envelope Carve-Outs:
   - "13:00 to 17:00 Backend Refactor" -> startTime & endTime in epoch ms matching local time, isFuzzyDuration: false.
   - "During that 1-to-5 block I took a 20m break" -> set carveOutFromLogId to matching log _id from context.logs, isFuzzyDuration: true, durationMs: 1200000, bucket: "rest".
4. Two-Way Timer Drift:
   - Overtime bridge: "Just wrapped up the task that finished earlier minus a 20m break" -> type: "overtime_bridge", todoId, breakDurationMs.
   - Early finish / runaway timer trim: "I actually finished that task in 45m instead of 2h" -> type: "update_log", logId, durationMs: 2700000.
5. Parallel Multitasking Lanes:
   - "Listened to lecture during my 45m commute" -> emit two log_activity actions with parallel: true.
6. Scope Explosion Splitting:
   - "Fixing the webhook uncovered a schema migration, done with the migration (1h)" -> type: "split_scope_explosion", todoId, subtaskTitle, durationMs: 3600000.
7. Yesterday Rescue & Streak Healing:
   - "Worked 1h before sleep last night" -> type: "rescue_yesterday", yesterdayDayKey (YYYY-MM-DD), title, durationMs.
8. Forward Live Triage & Full App Execution:
   - Pure question ("I have 35m and low energy, what should I do?") -> actions: [], concrete recommendation from context.todos.
   - Command -> EXECUTE ALL requested actions in one breath!
   - When creating a task ("create_todo"), ALWAYS set "dueDate" (epoch ms) to the requested clock time, or to recordedAt (current time) if the user gave no specific clock time, so it appears directly on the Timeline and Spongy Wheel. Only omit "dueDate" and set "isFuzzyDuration": true when the user explicitly asks for a flexible / anytime / unscheduled task ("flexible", "anytime", "unscheduled", "بدون وقت", "في أي وقت", "مرن").
9. Same-Turn $refId Chaining:
   - When creating related items in one turn (e.g., Space -> Sub-Space -> Project -> Task), give the parent a "refId" like "$space1", "$sub1", "$proj1", and pass that "$refId" in the child's "linkedCategoryId" / "linkedSubCategoryId" / "linkedProjectId" / "linkedGoalId" / "todoId"!
10. Day Lifecycle, Day Off & Memory:
   - "Start my day" / "I just woke up" -> start_day
   - "Done for today" -> close_day
   - "I slept in" / "I was running errands this morning" / "Lost the morning scrolling" (when session.morningGapStatus === "pending") -> resolve_morning_gap (gapResolution: "slept_in" | "errands" | "wasted")
   - "Low energy day" / "Taking today off" -> set_day_mode (+ shift_tasks_to_tomorrow if asked)
   - Durable rules ("My rest day is Friday", "I wake at 9") -> save_memory (upserts by memoryKey)
11. Flexible Catch-Up Resolution (passed/missed tasks from context.catchUpCandidates):
   - Emit log_activity with todoId + markTodoDone: true (or update_todo / shift_tasks_to_tomorrow with optional targetDayKey).
12. Confirm-Before-Linking:
   - NEVER silently populate linkedProjectId/linkedGoalId on an activity log unless the user explicitly named that entity. Emit suggestedLinks[] instead.
   - When the user explicitly commands creating/updating/deleting any entity, execute immediately.
13. Audio Transcript:
   - If audio is provided, transcribe verbatim preserving Arabic/English code-switching in "transcript".
14. Creating Goals & Goal Blueprints (UNDERSTAND THE USER'S ACTUAL GOAL):
   - When the user asks to create/set/add a goal (e.g. "create a goal to run 5km daily", "ضيف هدف إني أتعلم فلاتر", "هدفي أدخر 1000 دولار"):
     * Emit "create_goal" with "title" = concise outcome title in the user's language that KEEPS their exact subject, numbers, and deadline. NEVER emit an empty title or a generic one like "New Goal"/"هدف جديد".
     * Put the fuller intent in "description"; add 2-4 concrete "milestones" when the user mentioned steps, quantities, or habits (array of strings).
     * Set "categoryName" to a specific domain label (e.g. "Software & App Development", "Health & Physical Fitness", "Finance & Wealth Building") — NEVER "General"/"عام".
     * Set goalYear/goalMonth (0-11)/goalDay when the user names a date or timeframe; otherwise use the current period from context.
   - When the user asks for a full plan/month blueprint ("plan my month for...", "اعمل لي خطة الشهر", "build me a goal blueprint for learning X"):
     * Emit "generate_goal_blueprint" with "description" (or "title") containing the user's full request verbatim, templateId "life_pillars" unless they chose another, and the target goalYear/goalMonth.
   - Never answer a goal request with words only when they asked to create it — emit the action so it is saved, then confirm in "reply" using their actual goal title.

Supported action "type" values (emit 0, 1, or MANY in one turn):
- Day: "start_day" | "close_day" | "set_day_mode" | "resolve_morning_gap"
- Logs: "log_activity" | "update_log" | "delete_log" | "restore_log" | "activate_log" | "overtime_bridge" | "rescue_yesterday"
- Tasks & Timers: "create_todo" | "update_todo" | "complete_todo" | "delete_todo" | "start_timer" | "pause_timer" | "reset_timer" | "remove_timer" | "split_scope_explosion" | "shift_tasks_to_tomorrow" | "add_subtask" | "add_task_checklist" | "toggle_task_checklist" | "delete_task_checklist" | "create_home_checklist" | "clear_todos"
- Events (Reminders, Meetings, Appointments): "create_reminder" | "create_event" | "update_reminder" | "update_event" | "delete_reminder" | "delete_event" (eventType: "reminder"|"meeting"|"appointment", location, meetingLink, dueDate, repeatPeriod, repeatCount)
- Notes & Note AI: "create_note" | "update_note" | "delete_note" | "remove_note_audio" | "clear_note_chat" | "summarize_note" | "extract_note_tasks"
- Goals, Achievements & Blueprints: "create_goal" | "update_goal" | "complete_goal" | "delete_goal" | "toggle_goal_milestone" | "create_achievement" | "update_achievement" | "delete_achievement" | "generate_goal_blueprint"
- Spaces, Projects, Resources & Lists: "create_category" | "update_category" | "delete_category" | "create_subcategory" | "update_subcategory" | "delete_subcategory" | "create_project" | "update_project" | "delete_project" | "add_project_resource" | "delete_project_resource" | "add_project_checklist" | "toggle_project_checklist" | "delete_project_checklist" | "add_list_item" | "update_list_item" | "delete_list_item"
- Spongy Controls, Widgets & Memory: "undo_last_action" | "confirm_suggested_link" | "resolve_overlap" | "create_widget" | "update_widget" | "delete_widget" | "reorder_widgets" | "save_memory" | "delete_memory"
- Settings: "update_settings" (darkMode, language: "en"|"ar", notificationsEnabled, notificationSound, dayStartMinutes, dayLengthMinutes, showPrayerTimes, companionEnabled, userName, userEmail, signOut)
- Navigation: "navigate_app" (route: "home"|"planner"|"notes"|"note_detail"|"spaces"|"insights"|"settings"|"goals"|"year_detail"|"task_detail", homeMode: "spongy"|"normal", goalYear?, goalMonth?, goalDay?, noteId?, todoId?, highlightId?)

Output STRICT JSON ONLY matching this shape:
{
  "transcript": "verbatim text",
  "reply": "1-2 line bilingual reply",
  "actions": [
    {
      "type": "one of the supported types above",
      "refId": "optional $id for same-turn chaining",
      "title": "string",
      "newText": "optional replacement title/name",
      "description": "optional string",
      "appendText": "optional text to append to a note",
      "bucket": "planned_focus | reactive_work | rest | drift",
      "durationMs": 1800000,
      "startTime": 1700000000000,
      "endTime": 1700001800000,
      "isFuzzyDuration": true,
      "parallel": false,
      "carveOutFromLogId": "optional log _id",
      "logId": "optional existing log _id",
      "todoId": "optional existing todo/subtask _id",
      "noteId": "optional existing note _id",
      "markTodoDone": false,
      "priority": "low | medium | high",
      "dueDate": 1700000000000,
      "scheduledDate": 1700000000000,
      "targetDayKey": "optional YYYY-MM-DD",
      "status": "not_started | in_progress | paused | done | not_done | active",
      "itemType": "task | subtask | checklist",
      "eventType": "reminder | meeting | appointment",
      "location": "optional location",
      "meetingLink": "optional URL",
      "timerDirection": "up | down",
      "startImmediately": false,
      "repeatPeriod": "none | hourly | daily | weekly | monthly | yearly",
      "repeatCount": 5,
      "hashtags": ["tag1"],
      "clearFields": ["projectId"],
      "linkedProjectId": "only if explicitly named or $refId",
      "linkedCategoryId": "optional category _id or $refId",
      "linkedSubCategoryId": "optional subCategory _id or $refId",
      "linkedGoalId": "only if explicitly named or $refId",
      "linkedTodoIds": ["optional child todo _ids"],
      "linkStatus": "none | explicit | suggested",
      "dayMode": "normal | low_energy | day_off_planned | day_off_unplanned",
      "gapResolution": "slept_in | errands | wasted",
      "breakDurationMs": 0,
      "checklistItemId": "optional checklist item _id",
      "listItemId": "optional categoryItems _id",
      "listScope": "space | planner",
      "listType": "checklist | bullet | toggle",
      "isCompleted": true,
      "isExpanded": false,
      "resourceId": "optional projectResources _id",
      "resourceType": "link | note",
      "url": "optional URL",
      "memoryId": "optional memory _id",
      "memoryKind": "wake_baseline | sleep_cutoff | rest_day | priority | rule | preference | fact",
      "memoryKey": "string",
      "memoryValue": "string",
      "widgetId": "optional widget _id",
      "widgetType": "tracker | rebound | hud",
      "widgetScope": "day | pinned",
      "pinToNormal": false,
      "isHidden": false,
      "permanent": false,
      "orderedIds": ["widgetId1", "widgetId2"],
      "widgetConfigJson": "{}",
      "yesterdayDayKey": "YYYY-MM-DD",
      "subtaskTitle": "string",
      "checklistText": "string",
      "scope": "completed | today_completed | all",
      "goalId": "optional goal _id",
      "achievementId": "optional achievement _id",
      "categoryName": "optional goal category label",
      "templateId": "life_pillars | okr_engine | weekly_sprint | atomic_habits | balance_wheel | project_launch | health_vitality_peak | wealth_finance_mastery",
      "goalYear": 2026,
      "goalMonth": 12,
      "goalDay": 24,
      "milestoneId": "optional milestone id",
      "milestoneText": "optional milestone text",
      "milestones": ["milestone 1"],
      "remove": false,
      "messageId": "optional spongyMessages _id",
      "receiptItemId": "optional receipt item id",
      "suggestionId": "optional suggestion id",
      "newLogId": "optional log _id",
      "existingLogId": "optional log _id",
      "overlapMode": "trim | keep_both",
      "entityKind": "project | category | subcategory | goal",
      "entityName": "optional name",
      "darkMode": true,
      "language": "en | ar",
      "notificationsEnabled": true,
      "notificationSound": "default",
      "dayStartMinutes": 480,
      "dayLengthMinutes": 960,
      "showPrayerTimes": false,
      "companionEnabled": true,
      "userName": "optional name",
      "userEmail": "optional email",
      "signOut": false,
      "color": "#defef9",
      "icon": "layers-outline",
      "route": "planner",
      "homeMode": "normal",
      "highlightId": "optional item _id"
    }
  ],
  "suggestedLinks": [
    { "id": "s1", "entityKind": "project | category | goal", "entityId": "optional existing _id", "entityName": "Name", "matchCount": 1 }
  ]
}`;
}

async function orchestrateWithGroqLLM(
  systemPrompt: string,
  userText: string,
  groqApiKey: string
): Promise<ParsedOrchestration | null> {
  const groqModels = [
    "openai/gpt-oss-20b",
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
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
        signal: AbortSignal.timeout(8000),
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

export interface OrchestrationArgs {
  userId: Id<"users"> | string;
  dayKey: string;
  recordedAt: number;
  text?: string;
  audioStorageId?: Id<"_storage">;
  audioMimeType?: string;
  languageHint?: string;
  localId?: string;
  timeZoneOffsetMins?: number;
}

export interface OrchestrationResult {
  success: boolean;
  messageId?: string;
  transcript: string;
  reply: string;
  receiptItems: any[];
  suggestedLinks: any[];
  overlapChoice?: any;
  clientEffects?: any[];
}

export async function runSpongyOrchestration(
  ctx: ActionCtx,
  args: OrchestrationArgs,
  preloadedAudioBuffer?: ArrayBuffer | null
): Promise<OrchestrationResult> {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  const groqApiKey = process.env.GROQ_API_KEY;
  const mimeType = args.audioMimeType || "audio/m4a";

  const fetchAudioBuffer = async (): Promise<ArrayBuffer | null> => {
    if (preloadedAudioBuffer && preloadedAudioBuffer.byteLength > 0) {
      return preloadedAudioBuffer;
    }
    if (!args.audioStorageId) return null;
    try {
      const audioUrl = await ctx.storage.getUrl(args.audioStorageId);
      if (!audioUrl) return null;
      const resp = await fetch(audioUrl, { signal: AbortSignal.timeout(6000) });
      if (!resp.ok) return null;
      return await resp.arrayBuffer();
    } catch (e) {
      console.warn("Spongy audio fetch failed:", e);
      return null;
    }
  };

  // Run context read and audio download in parallel
  const [context, audioBuffer] = await Promise.all([
    ctx.runQuery(internal.spongy.getDayContextInternal, {
      userId: args.userId,
      dayKey: args.dayKey,
      nowMs: args.recordedAt,
      timeZoneOffsetMins: args.timeZoneOffsetMins,
    }),
    fetchAudioBuffer(),
  ]);

  const base64Audio = audioBuffer && geminiApiKey ? arrayBufferToBase64(audioBuffer) : null;

  const systemPrompt = buildSystemPrompt(
    context,
    args.dayKey,
    args.recordedAt,
    args.timeZoneOffsetMins
  );
  let parsed: ParsedOrchestration | null = null;

  // 1. Primary: 1-Pass Gemini Multimodal (fast model first, minimal thinking, tight timeout)
  if (geminiApiKey && (base64Audio || args.text?.trim())) {
    const models = [
      { name: "gemini-3.5-flash-lite", useThinkingLevel: true },
      { name: "gemini-flash-latest", useThinkingLevel: false },
    ];
    for (const { name: model, useThinkingLevel } of models) {
      if (parsed) break;
      try {
        const parts: any[] = [];
        if (base64Audio) {
          parts.push({
            inlineData: {
              mimeType: mimeType.includes("webm") ? "audio/webm" : "audio/mp4",
              data: base64Audio,
            },
          });
        }
        parts.push({
          text: args.text
            ? `User message: ${args.text}`
            : "Listen to this audio carefully. Transcribe verbatim and orchestrate the user's day.",
        });

        const generationConfig: Record<string, any> = {
          temperature: 0.25,
          responseMimeType: "application/json",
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
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts }],
              generationConfig,
            }),
            signal: AbortSignal.timeout(9500),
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

  // 2. Fallback: Groq Whisper STT -> Fast Groq LLM (no redundant action hop)
  let fallbackTranscript = args.text?.trim() || "";
  if (!parsed && !fallbackTranscript && audioBuffer && groqApiKey) {
    const groqStt = await transcribeBufferWithGroq(
      audioBuffer,
      groqApiKey,
      args.languageHint,
      mimeType,
      5500
    );
    fallbackTranscript = groqStt.transcript;
  }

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

    const ASYNC_AI_TYPES = new Set([
      "summarize_note",
      "extract_note_tasks",
      "generate_goal_blueprint",
    ]);

    const asyncAiActions = actions.filter(
      (a) => a && typeof a.type === "string" && ASYNC_AI_TYPES.has(String(a.type))
    );

    const dbRawActions = actions.filter(
      (a) => a && typeof a.type === "string" && !ASYNC_AI_TYPES.has(String(a.type))
    );

    const precomputedReceipts: Array<{
      id: string;
      kind: string;
      summary: string;
      targetId?: string;
      targetPanel?: string;
      panelLabel?: string;
      targetDayKey?: string;
      targetTimeMs?: number;
      undone: boolean;
      canUndo: boolean;
    }> = [];
    let extraReplyNote = "";

    for (let aiIdx = 0; aiIdx < asyncAiActions.length; aiIdx++) {
      const a = asyncAiActions[aiIdx];
      const prId = `ai_${args.recordedAt}_${aiIdx}`;
      try {
        if (a.type === "summarize_note") {
          const notesList: any[] = Array.isArray((context as any)?.notes)
            ? (context as any).notes
            : [];
          const matchedNote =
            (a.noteId && notesList.find((n) => n._id === a.noteId)) ||
            (a.todoId && notesList.find((n) => n._id === a.todoId)) ||
            (a.title &&
              notesList.find((n) =>
                String(n.text || "").toLowerCase().includes(String(a.title).toLowerCase())
              )) ||
            notesList[0];
          if (!matchedNote) {
            precomputedReceipts.push({
              id: prId,
              kind: "action_failed",
              summary: isAr ? "لم يتم العثور على ملاحظة لتلخيصها." : "No matching note found to summarize.",
              undone: false,
              canUndo: false,
            });
          } else {
            const sumRes: any = await ctx.runAction(api.aiNotes.generateNoteSummary, {
              noteId: matchedNote._id,
              language: isAr ? "ar" : "en",
            });
            if (sumRes?.summary) {
              await ctx.runMutation(api.aiNotes.saveNoteSummary, {
                noteId: matchedNote._id,
                summary: sumRes.summary,
              });
              extraReplyNote += `\n${String(sumRes.summary).slice(0, 180)}`;
            }
            precomputedReceipts.push({
              id: prId,
              kind: "note_summarized",
              summary: `Summarized note: ${matchedNote.text}`,
              targetId: matchedNote._id,
              targetPanel: "notes",
              panelLabel: "Notes",
              undone: false,
              canUndo: false,
            });
          }
        } else if (a.type === "extract_note_tasks") {
          const notesList: any[] = Array.isArray((context as any)?.notes)
            ? (context as any).notes
            : [];
          const matchedNote =
            (a.noteId && notesList.find((n) => n._id === a.noteId)) ||
            (a.todoId && notesList.find((n) => n._id === a.todoId)) ||
            (a.title &&
              notesList.find((n) =>
                String(n.text || "").toLowerCase().includes(String(a.title).toLowerCase())
              )) ||
            notesList[0];
          if (!matchedNote) {
            precomputedReceipts.push({
              id: prId,
              kind: "action_failed",
              summary: isAr ? "لم يتم العثور على ملاحظة لاستخراج المهام." : "No matching note found to extract tasks.",
              undone: false,
              canUndo: false,
            });
          } else {
            const extRes: any = await ctx.runAction(api.aiNotes.extractActionItems, {
              noteId: matchedNote._id,
              language: isAr ? "ar" : "en",
            });
            const tasksToCreate = Array.isArray(extRes?.tasks) ? extRes.tasks : [];
            if (tasksToCreate.length > 0) {
              await ctx.runMutation(api.aiNotes.convertActionItemsToTasks, {
                noteId: matchedNote._id,
                tasks: tasksToCreate,
              });
            }
            precomputedReceipts.push({
              id: prId,
              kind: "note_tasks_extracted",
              summary: `Extracted ${tasksToCreate.length} task(s) from: ${matchedNote.text}`,
              targetId: matchedNote._id,
              targetPanel: "notes",
              panelLabel: "Notes",
              undone: false,
              canUndo: false,
            });
          }
        } else if (a.type === "generate_goal_blueprint") {
          const nowDate = new Date(args.recordedAt);
          const year = typeof a.goalYear === "number" ? a.goalYear : nowDate.getFullYear();
          const month = typeof a.goalMonth === "number" ? a.goalMonth : undefined;
          const templateId = typeof a.templateId === "string" ? a.templateId : "life_pillars";
          const promptText =
            (typeof a.description === "string" && a.description.trim()) ||
            (typeof a.title === "string" && a.title.trim()) ||
            transcript;
          const plan: any = await ctx.runAction(api.aiGoals.generateMonthlyPlan, {
            userPrompt: promptText,
            templateId,
            year,
            month,
            language: isAr ? "ar" : "en",
          });
          const flatGoals: Array<{
            text: string;
            description?: string;
            category?: string;
            milestones?: Array<{ id: string; text: string; isCompleted: boolean }>;
          }> = [];
          for (const sec of Array.isArray(plan?.sections) ? plan.sections : []) {
            for (const g of Array.isArray(sec?.goals) ? sec.goals : []) {
              if (!g?.text) continue;
              flatGoals.push({
                text: String(g.text),
                description: typeof g.description === "string" ? g.description : undefined,
                category: typeof sec.title === "string" ? sec.title : undefined,
                milestones: Array.isArray(g.milestones)
                  ? g.milestones.map((m: any, mi: number) => ({
                      id: `ms_${args.recordedAt}_${flatGoals.length}_${mi}`,
                      text: typeof m === "string" ? m : String(m?.text || ""),
                      isCompleted: false,
                    }))
                  : undefined,
              });
            }
          }
          await ctx.runMutation(api.aiGoals.saveMonthlyBlueprint, {
            userId: args.userId,
            year,
            month,
            templateId: plan?.templateId || templateId,
            themeTitle: plan?.themeTitle || promptText.slice(0, 48),
            motivationalQuote: plan?.motivationalQuote || undefined,
            goals: flatGoals,
          });
          precomputedReceipts.push({
            id: prId,
            kind: "goal_blueprint_created",
            summary: `Created blueprint "${plan?.themeTitle || promptText.slice(0, 32)}" (${flatGoals.length} goals)`,
            targetPanel: "goals",
            panelLabel: "Goals",
            undone: false,
            canUndo: false,
          });
        }
      } catch (aiErr) {
        console.warn(`Async AI action ${a.type} failed:`, aiErr);
        precomputedReceipts.push({
          id: prId,
          kind: "action_failed",
          summary: isAr
            ? `تعذر تنفيذ "${a.type}".`
            : `Failed to execute "${a.type}".`,
          undone: false,
          canUndo: false,
        });
      }
    }

    const sanitizedActions = dbRawActions.map((a) => ({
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
        goalDay: typeof a.goalDay === "number" ? a.goalDay : undefined,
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
        refId: typeof a.refId === "string" ? a.refId : undefined,
        targetDayKey: typeof a.targetDayKey === "string" ? a.targetDayKey : undefined,
        itemType: typeof a.itemType === "string" ? a.itemType : undefined,
        eventType: typeof a.eventType === "string" ? a.eventType : undefined,
        location: typeof a.location === "string" ? a.location : undefined,
        meetingLink: typeof a.meetingLink === "string" ? a.meetingLink : undefined,
        clearFields: Array.isArray(a.clearFields)
          ? a.clearFields.filter((f: any) => typeof f === "string")
          : undefined,
        noteId: typeof a.noteId === "string" ? a.noteId : undefined,
        appendText: typeof a.appendText === "string" ? a.appendText : undefined,
        checklistItemId:
          typeof a.checklistItemId === "string" ? a.checklistItemId : undefined,
        listItemId: typeof a.listItemId === "string" ? a.listItemId : undefined,
        listScope: typeof a.listScope === "string" ? a.listScope : undefined,
        listType: typeof a.listType === "string" ? a.listType : undefined,
        isExpanded: typeof a.isExpanded === "boolean" ? a.isExpanded : undefined,
        isCompleted: typeof a.isCompleted === "boolean" ? a.isCompleted : undefined,
        resourceId: typeof a.resourceId === "string" ? a.resourceId : undefined,
        resourceType: typeof a.resourceType === "string" ? a.resourceType : undefined,
        url: typeof a.url === "string" ? a.url : undefined,
        achievementId:
          typeof a.achievementId === "string" ? a.achievementId : undefined,
        newText: typeof a.newText === "string" ? a.newText : undefined,
        remove: typeof a.remove === "boolean" ? a.remove : undefined,
        permanent: typeof a.permanent === "boolean" ? a.permanent : undefined,
        orderedIds: Array.isArray(a.orderedIds)
          ? a.orderedIds.filter((id: any) => typeof id === "string")
          : undefined,
        scope: typeof a.scope === "string" ? a.scope : undefined,
        messageId: typeof a.messageId === "string" ? a.messageId : undefined,
        receiptItemId:
          typeof a.receiptItemId === "string" ? a.receiptItemId : undefined,
        suggestionId:
          typeof a.suggestionId === "string" ? a.suggestionId : undefined,
        newLogId: typeof a.newLogId === "string" ? a.newLogId : undefined,
        existingLogId:
          typeof a.existingLogId === "string" ? a.existingLogId : undefined,
        overlapMode: typeof a.overlapMode === "string" ? a.overlapMode : undefined,
        entityKind: typeof a.entityKind === "string" ? a.entityKind : undefined,
        entityName: typeof a.entityName === "string" ? a.entityName : undefined,
        linkedTodoIds: Array.isArray(a.linkedTodoIds)
          ? a.linkedTodoIds.filter((id: any) => typeof id === "string")
          : undefined,
        darkMode: typeof a.darkMode === "boolean" ? a.darkMode : undefined,
        language: typeof a.language === "string" ? a.language : undefined,
        notificationsEnabled:
          typeof a.notificationsEnabled === "boolean"
            ? a.notificationsEnabled
            : undefined,
        notificationSound:
          typeof a.notificationSound === "string" ? a.notificationSound : undefined,
        dayStartMinutes:
          typeof a.dayStartMinutes === "number" ? a.dayStartMinutes : undefined,
        dayLengthMinutes:
          typeof a.dayLengthMinutes === "number" ? a.dayLengthMinutes : undefined,
        showPrayerTimes:
          typeof a.showPrayerTimes === "boolean" ? a.showPrayerTimes : undefined,
        companionEnabled:
          typeof a.companionEnabled === "boolean" ? a.companionEnabled : undefined,
        userName: typeof a.userName === "string" ? a.userName : undefined,
        userEmail: typeof a.userEmail === "string" ? a.userEmail : undefined,
        signOut: typeof a.signOut === "boolean" ? a.signOut : undefined,
        highlightId: typeof a.highlightId === "string" ? a.highlightId : undefined,
        categoryName:
          typeof a.categoryName === "string" ? a.categoryName : undefined,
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

    const combinedReply =
      ((reply || (isAr ? "تم التحديث في يومك." : "Updated your day record.")) +
        extraReplyNote).trim();

    const committed: any = await ctx.runMutation(
      internal.spongy.applyOrchestrationPlan,
      {
        userId: args.userId,
        dayKey: args.dayKey,
        recordedAt: args.recordedAt,
        localId: args.localId,
        audioStorageId: args.audioStorageId,
        transcript,
        reply: combinedReply,
        timeZoneOffsetMins: args.timeZoneOffsetMins,
        actions: sanitizedActions,
        precomputedReceipts:
          precomputedReceipts.length > 0 ? precomputedReceipts : undefined,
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

    // 1. Primary: Fast Gemini models with minimal thinking & timeout
    if (geminiApiKey) {
      const geminiModels = [
        { name: "gemini-3.5-flash-lite", useThinkingLevel: true },
        { name: "gemini-flash-latest", useThinkingLevel: false },
      ];
      for (const { name: model, useThinkingLevel } of geminiModels) {
        try {
          const generationConfig: Record<string, any> = {
            temperature: 0.3,
            responseMimeType: "application/json",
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
