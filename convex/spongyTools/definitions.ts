export interface NeutralToolSchema {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, any>;
    required?: string[];
  };
}

const TIME_SPEC_SCHEMA = {
  type: "object",
  description:
    "Semantic local time specification. NEVER compute Unix epoch milliseconds. Provide localTime (e.g. '08:00', '14:30', '8:00 AM'), relativeMinutes (e.g. -120 for 2h ago, +30 for in 30m), dateOffsetDays (0=today, -1=yesterday, 1=tomorrow), or dateKey ('YYYY-MM-DD').",
  properties: {
    localTime: {
      type: "string",
      description:
        "Strict 24-hour 'HH:mm' (e.g. '07:00' for 7 AM, '19:00' for 7 PM, '10:00' for 10 AM) or explicit '7:00 AM' / '7:00 PM'. Never pass '07:00' when you mean 7 PM.",
    },
    dateKey: { type: "string", description: "Optional explicit date 'YYYY-MM-DD'" },
    dateOffsetDays: { type: "number", description: "0=today, -1=yesterday, 1=tomorrow" },
    relativeMinutes: { type: "number", description: "Minutes relative to anchor/now (e.g. -120 for 2h ago)" },
    anchor: { type: "string", enum: ["now", "day_start", "wake_baseline"] },
  },
};

export const SPONGY_TOOLS: NeutralToolSchema[] = [
  {
    name: "query_workspace",
    description:
      "Read/search workspace entities on demand when not already visible in context or to inspect a specific day or check a time window for collisions before mutating.",
    parameters: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          enum: [
            "tasks",
            "logs",
            "events",
            "notes",
            "goals",
            "spaces",
            "memories",
            "widgets",
            "check_collisions",
          ],
        },
        query: { type: "string", description: "Optional search keyword" },
        dateKey: { type: "string", description: "Optional YYYY-MM-DD" },
        startTime: TIME_SPEC_SCHEMA,
        endTime: TIME_SPEC_SCHEMA,
        durationMinutes: { type: "number" },
      },
      required: ["domain"],
    },
  },
  {
    name: "manage_day_session",
    description:
      "Manage the user's awake day lifecycle: start_day (supports retroactive startTime like 08:00!), close_day, set_day_mode, or resolve_morning_gap.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["start_day", "close_day", "set_day_mode", "resolve_morning_gap"],
        },
        startTime: TIME_SPEC_SCHEMA,
        dayMode: {
          type: "string",
          enum: ["normal", "low_energy", "day_off_planned", "day_off_unplanned"],
        },
        gapResolution: { type: "string", enum: ["slept_in", "errands", "wasted"] },
        title: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_task",
    description:
      "Create, update, complete, delete, split_subtask, or shift_tasks. Supports retroactive start times (e.g. started at 08:00), exact durations, countdown ('down') vs stopwatch ('up') timers, and links to projects/categories/goals. Enforces strict invariants: countdown ('down') MUST have durationMinutes > 0; stopwatch ('up') never caps duration. If the task already exists today, prefer 'update' instead of creating a duplicate.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["create", "update", "complete", "delete", "split_subtask", "shift_tasks", "clear_todos"],
        },
        todoId: { type: "string", description: "Existing task _id if known" },
        title: { type: "string", description: "Task title (for create, or target lookup if todoId omitted)" },
        newTitle: { type: "string", description: "Replacement title when renaming via update" },
        description: { type: "string" },
        status: {
          type: "string",
          enum: ["not_started", "in_progress", "paused", "done", "not_done"],
        },
        startTime: TIME_SPEC_SCHEMA,
        endTime: TIME_SPEC_SCHEMA,
        durationMinutes: {
          type: "number",
          description: "Target duration in minutes (for countdown) or elapsed minutes (when timerDirection='up' and hasElapsedTimeOnly=true).",
        },
        timerDirection: {
          type: "string",
          enum: ["up", "down"],
          description: "'down' for countdown timer (requires durationMinutes > 0), 'up' for stopwatch / elapsed count-up timer.",
        },
        hasElapsedTimeOnly: {
          type: "boolean",
          description: "Set true when user gave how long they ALREADY worked without an explicit clock start (e.g. 'worked 2h so far, time up').",
        },
        startImmediately: {
          type: "boolean",
          description: "True if the user is actively working on this task now (or started earlier and is still working).",
        },
        parallel: {
          type: "boolean",
          description: "Set true only if user explicitly wants this task running simultaneously alongside another active task.",
        },
        isFlexible: {
          type: "boolean",
          description: "True only if user explicitly wants an unscheduled/anytime task with no clock time.",
        },
        priority: { type: "string", enum: ["low", "medium", "high"] },
        linkedProjectId: { type: "string" },
        linkedCategoryId: { type: "string" },
        linkedSubCategoryId: { type: "string" },
        linkedGoalId: { type: "string" },
        hashtags: { type: "array", items: { type: "string" } },
        clearFields: { type: "array", items: { type: "string" } },
        subtaskTitle: { type: "string" },
        targetDayKey: {
          type: "string",
          description:
            "YYYY-MM-DD target date (for creating tasks on another day such as tomorrow without an exact clock time, or for shift_tasks).",
        },
        excludeTodoIds: { type: "array", items: { type: "string" } },
        scope: { type: "string", enum: ["completed", "today_completed", "all"] },
        confirmed: {
          type: "boolean",
          description: "MUST be true only after user explicitly confirmed a destructive bulk clear_todos.",
        },
        deleteLogsToo: {
          type: "boolean",
          description: "For delete: default false preserves worked history in activityLogs.",
        },
        conflictPolicy: {
          type: "string",
          enum: ["warn_only", "ripple_flexible", "keep_parallel"],
        },
      },
      required: ["action"],
    },
  },
  {
    name: "control_timer",
    description:
      "Control live/paused/completed task timers: start, pause, resume, reset, remove, add_work_session (e.g. user finished a task in the morning and came back for 30m later — supports append_timed, append_fuzzy, extend_last_segment, and stillWorking=true!), carve_break (split a work session around a break/pause), or reconcile_overtime.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "start",
            "pause",
            "resume",
            "reset",
            "remove",
            "add_work_session",
            "carve_break",
            "reconcile_overtime",
          ],
        },
        todoId: { type: "string" },
        logId: { type: "string" },
        title: { type: "string" },
        startTime: TIME_SPEC_SCHEMA,
        endTime: TIME_SPEC_SCHEMA,
        durationMinutes: { type: "number" },
        timerDirection: { type: "string", enum: ["up", "down"] },
        hasElapsedTimeOnly: { type: "boolean" },
        parallel: { type: "boolean" },
        sessionMode: {
          type: "string",
          enum: ["append_timed", "append_fuzzy", "extend_last_segment"],
          description: "For add_work_session: append_timed adds a separate window (default if timed/recent), append_fuzzy adds un-timestamped effort, extend_last_segment stretches the morning block's end time.",
        },
        stillWorking: {
          type: "boolean",
          description: "For add_work_session: true if user is actively continuing the reopened task right now.",
        },
        breakDurationMinutes: { type: "number" },
        conflictPolicy: {
          type: "string",
          enum: ["warn_only", "ripple_flexible", "keep_parallel"],
        },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_activity_log",
    description:
      "Log, update, delete, restore, activate_to_live_task, resolve_overlap, or confirm_link for retroactive/finished blocks, breaks/rest, reactive work, drift, parallel multitasking, or yesterday rescue.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["log", "update", "delete", "restore", "activate_to_live_task", "resolve_overlap", "confirm_link"],
        },
        logId: { type: "string" },
        todoId: { type: "string" },
        title: { type: "string" },
        bucket: { type: "string", enum: ["planned_focus", "reactive_work", "rest", "drift"] },
        startTime: TIME_SPEC_SCHEMA,
        endTime: TIME_SPEC_SCHEMA,
        durationMinutes: { type: "number" },
        isFuzzyDuration: { type: "boolean" },
        parallel: { type: "boolean" },
        carveOutFromLogId: { type: "string" },
        markTodoDone: { type: "boolean" },
        linkedProjectId: { type: "string" },
        linkedCategoryId: { type: "string" },
        linkedGoalId: { type: "string" },
        newLogId: { type: "string" },
        existingLogId: { type: "string" },
        overlapMode: { type: "string", enum: ["trim", "keep_both"] },
        entityKind: { type: "string", enum: ["project", "category", "subcategory", "goal"] },
        entityId: { type: "string" },
        entityName: { type: "string" },
        messageId: { type: "string" },
        suggestionId: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_event",
    description:
      "Create, update, or delete point-in-time calendar events: reminders, meetings, or appointments (with optional repeat rules, location, meetingLink). Never use a countdown timer for a point-in-time event unless explicitly asked.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        todoId: { type: "string" },
        eventType: { type: "string", enum: ["reminder", "meeting", "appointment"] },
        title: { type: "string" },
        newTitle: { type: "string" },
        description: { type: "string" },
        dueTime: TIME_SPEC_SCHEMA,
        location: { type: "string" },
        meetingLink: { type: "string" },
        repeatPeriod: { type: "string", enum: ["none", "hourly", "daily", "weekly", "monthly", "yearly"] },
        repeatCount: { type: "number" },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_checklist",
    description:
      "Add, toggle, or delete checklist items inside a task, project, or space/planner list, or create a home checklist card.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "create_home_checklist",
            "add_task_item",
            "toggle_task_item",
            "delete_task_item",
            "add_project_item",
            "toggle_project_item",
            "delete_project_item",
            "add_list_item",
            "toggle_list_item",
            "delete_list_item",
          ],
        },
        todoId: { type: "string" },
        projectId: { type: "string" },
        categoryId: { type: "string" },
        subCategoryId: { type: "string" },
        itemId: { type: "string" },
        text: { type: "string" },
        listScope: { type: "string", enum: ["space", "planner"] },
        listType: { type: "string", enum: ["checklist", "bullet", "toggle"] },
        isCompleted: { type: "boolean" },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_goal",
    description:
      "Create, update, complete, delete goals, toggle milestones, create achievements, or generate a full monthly goal blueprint. NOTE: goalMonth is 0-indexed (0=Jan..11=Dec). In preview/confirmation mode, prefer action='create' with milestones[] instead of 'generate_blueprint'.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "create",
            "update",
            "complete",
            "delete",
            "toggle_milestone",
            "create_achievement",
            "generate_blueprint",
          ],
        },
        goalId: { type: "string" },
        title: { type: "string" },
        newTitle: { type: "string" },
        description: { type: "string" },
        categoryName: { type: "string" },
        goalYear: {
          type: "number",
          description:
            "4-digit calendar year (e.g. 2027 when 'next month' from December 2026).",
        },
        goalMonth: {
          type: "number",
          description:
            "0-indexed month integer: 0=Jan, 1=Feb, 2=Mar, ..., 10=Nov, 11=Dec. IMPORTANT: 'next month' from Dec 2026 is goalYear=2027, goalMonth=0 (NOT 1!). Omit only for whole-year goals.",
        },
        goalDay: { type: "number" },
        milestones: { type: "array", items: { type: "string" } },
        milestoneId: { type: "string" },
        milestoneText: { type: "string" },
        isCompleted: { type: "boolean" },
        templateId: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_space",
    description:
      "Create, update, or delete Spaces (categories), Sub-Spaces (subcategories), Projects, and Project Resources. Chain sequentially using returned _id values!",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "create_category",
            "update_category",
            "delete_category",
            "create_subcategory",
            "update_subcategory",
            "delete_subcategory",
            "create_project",
            "update_project",
            "delete_project",
            "add_resource",
            "delete_resource",
          ],
        },
        categoryId: { type: "string" },
        subCategoryId: { type: "string" },
        projectId: { type: "string" },
        resourceId: { type: "string" },
        title: { type: "string" },
        newTitle: { type: "string" },
        description: { type: "string" },
        color: { type: "string" },
        icon: { type: "string" },
        url: { type: "string" },
        resourceType: { type: "string", enum: ["link", "note"] },
        linkedGoalId: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_note",
    description:
      "Create, update, append, delete notes, or trigger AI summarize / extract_tasks.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["create", "update", "append", "delete", "summarize", "extract_tasks"],
        },
        noteId: { type: "string" },
        title: { type: "string" },
        newTitle: { type: "string" },
        description: { type: "string" },
        appendText: { type: "string" },
        hashtags: { type: "array", items: { type: "string" } },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_memory",
    description: "Save (upsert by key) or delete durable user preferences/rules (wake_baseline, sleep_cutoff, rest_day, rule, preference, fact).",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["save", "delete"] },
        memoryId: { type: "string" },
        kind: {
          type: "string",
          enum: ["wake_baseline", "sleep_cutoff", "rest_day", "priority", "rule", "preference", "fact"],
        },
        key: { type: "string" },
        value: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_widget",
    description: "Create, update, delete, or reorder Spongy day/pinned widgets.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete", "reorder"] },
        widgetId: { type: "string" },
        title: { type: "string" },
        widgetType: { type: "string", enum: ["tracker", "rebound", "hud"] },
        scope: { type: "string", enum: ["day", "pinned"] },
        pinToNormal: { type: "boolean" },
        isHidden: { type: "boolean" },
        configJson: { type: "string" },
        orderedIds: { type: "array", items: { type: "string" } },
      },
      required: ["action"],
    },
  },
  {
    name: "update_settings",
    description: "Update app settings: darkMode, language ('en'|'ar'), notificationsEnabled, notificationSound, dayStartMinutes, dayLengthMinutes, showPrayerTimes, companionEnabled, userName.",
    parameters: {
      type: "object",
      properties: {
        darkMode: { type: "boolean" },
        language: { type: "string", enum: ["en", "ar"] },
        notificationsEnabled: { type: "boolean" },
        notificationSound: { type: "string" },
        dayStartMinutes: { type: "number" },
        dayLengthMinutes: { type: "number" },
        showPrayerTimes: { type: "boolean" },
        companionEnabled: { type: "boolean" },
        userName: { type: "string" },
      },
    },
  },
  {
    name: "navigate_or_undo",
    description: "Navigate to an app screen or undo a recent Spongy action/receipt.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["navigate", "undo_last_action", "undo_receipt"] },
        route: {
          type: "string",
          enum: ["home", "planner", "notes", "note_detail", "spaces", "insights", "settings", "goals", "year_detail"],
        },
        homeMode: { type: "string", enum: ["spongy", "normal"] },
        noteId: { type: "string" },
        todoId: { type: "string" },
        goalYear: {
          type: "number",
          description:
            "4-digit calendar year (e.g. 2027 when 'next month' from December 2026).",
        },
        goalMonth: {
          type: "number",
          description:
            "0-indexed month integer: 0=Jan, 1=Feb, 2=Mar, ..., 10=Nov, 11=Dec. IMPORTANT: 'next month' from Dec 2026 is goalYear=2027, goalMonth=0 (NOT 1!). Omit only for whole-year goals.",
        },
        goalDay: { type: "number" },
        highlightId: { type: "string" },
        messageId: { type: "string" },
        receiptItemId: { type: "string" },
      },
      required: ["action"],
    },
  },
];

function cleanSchemaForGemini(schema: any): any {
  if (!schema || typeof schema !== "object") return schema;
  const out: any = {};
  if (schema.type) out.type = String(schema.type).toUpperCase();
  if (schema.description) out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum;
  if (Array.isArray(schema.required)) out.required = schema.required;
  if (schema.properties && typeof schema.properties === "object") {
    out.properties = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      out.properties[k] = cleanSchemaForGemini(v);
    }
  }
  if (schema.items) {
    out.items = cleanSchemaForGemini(schema.items);
  }
  return out;
}

export function toGeminiTools() {
  return [
    {
      functionDeclarations: SPONGY_TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: cleanSchemaForGemini(t.parameters),
      })),
    },
  ];
}

export function toOpenAITools() {
  return SPONGY_TOOLS.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));
}
