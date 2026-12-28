import { defineSchema, defineTable } from "convex/server";
import { v, Infer } from "convex/values";
import { Doc } from "./_generated/dataModel";

export const taskStatusValidator = v.union(
  v.literal("not_started"),
  v.literal("not_done"),
  v.literal("in_progress"),
  v.literal("paused"),
  v.literal("done")
);

export type TaskStatus = Infer<typeof taskStatusValidator>;
export type Task = Doc<"todos">;

export default defineSchema({
  users: defineTable({
    email: v.optional(v.string()),
    password: v.optional(v.string()), // Hashed
    name: v.optional(v.string()),
    isAnonymous: v.optional(v.boolean()),
    language: v.optional(v.string()), // "en", "ar"
    notificationsEnabled: v.optional(v.boolean()),
    notificationSound: v.optional(v.string()),
    notificationPreferences: v.optional(
      v.object({
        timers: v.optional(v.boolean()),
        reminders: v.optional(v.boolean()),
        dailyNudges: v.optional(v.boolean()),
        streakRescue: v.optional(v.boolean()),
        prayerQuietMode: v.optional(v.boolean()),
        quietHoursStart: v.optional(v.number()),
        quietHoursEnd: v.optional(v.number()),
      })
    ),
    lastActiveAt: v.optional(v.number()),
    timezoneOffsetMins: v.optional(v.number()),
    timezone: v.optional(v.string()),
    profilePictureUrl: v.optional(v.string()),
    profilePictureId: v.optional(v.id("_storage")),
    dayStartMinutes: v.optional(v.number()),
    dayLengthMinutes: v.optional(v.number()),
    showPrayerTimes: v.optional(v.boolean()),
  }).index("by_email", ["email"]),

  todos: defineTable({
    userId: v.optional(v.union(v.id("users"), v.string())),
    text: v.string(),
    isCompleted: v.optional(v.boolean()), 
    status: v.optional(taskStatusValidator), 
    timerDuration: v.optional(v.number()), 
    timerDirection: v.optional(v.string()), // 'up' | 'down'
    timerStartTime: v.optional(v.number()), 
    timerFirstStartTime: v.optional(v.number()), 
    timeLeftAtPause: v.optional(v.number()), 
    timerPausedAt: v.optional(v.number()),
    timerSegments: v.optional(
      v.array(
        v.object({
          startedAt: v.number(),
          endedAt: v.optional(v.number()),
        })
      )
    ),
    dueDate: v.optional(v.number()), 
    projectId: v.optional(v.string()), 
    categoryId: v.optional(v.id("projectCategories")),
    subCategoryId: v.optional(v.id("projectSubCategories")),
    goalId: v.optional(v.id("yearlyGoals")),
    description: v.optional(v.string()),
    location: v.optional(v.string()),
    meetingLink: v.optional(v.string()),
    priority: v.optional(v.string()), 
    date: v.optional(v.number()), 
    parentId: v.optional(v.id("todos")),
    type: v.optional(v.string()), // 'task' | 'note' | 'reminder'
    // Repeat support for reminders/meetings: period + occurrence count.
    // Absent = does not repeat. 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly'
    repeatPeriod: v.optional(v.string()),
    repeatCount: v.optional(v.number()),
    hashtags: v.optional(v.array(v.string())),
    completedAt: v.optional(v.number()),
    autoCompletedAt: v.optional(v.number()),
    actualDurationMs: v.optional(v.number()),
    originDayKey: v.optional(v.string()),
    // Voice & Audio fields
    audioStorageId: v.optional(v.id("_storage")),
    audioDuration: v.optional(v.number()), // in seconds
    audioMimeType: v.optional(v.string()),
    audioFileSize: v.optional(v.number()),
    // Speech-to-Text fields
    transcript: v.optional(v.string()),
    transcriptLanguage: v.optional(v.string()),
    transcriptStatus: v.optional(
      v.union(
        v.literal("none"),
        v.literal("recording"),
        v.literal("transcribing"),
        v.literal("completed"),
        v.literal("failed")
      )
    ),
    transcriptError: v.optional(v.string()),
    // Client-generated idempotency key for offline-created docs. Replays of a
    // queued addTodo with the same localId return the existing doc instead of
    // creating a duplicate.
    localId: v.optional(v.string()),
    // AI Note Intelligence fields
    aiSummary: v.optional(v.string()),
    aiActionItems: v.optional(v.array(v.string())),
    aiChatHistory: v.optional(
      v.array(
        v.object({
          id: v.optional(v.string()),
          role: v.union(v.literal("user"), v.literal("model"), v.literal("system")),
          content: v.string(),
          timestamp: v.number(),
        })
      )
    ),
  }).index("by_user", ["userId"])
    .index("by_user_type", ["userId", "type"])
    .index("by_user_status", ["userId", "status"])
    .index("by_parent", ["parentId"])
    .index("by_goal", ["goalId"])
    .index("by_category", ["categoryId"])
    .index("by_project", ["projectId"])
    .index("by_local_id", ["localId"]),

  projectCategories: defineTable({
    userId: v.optional(v.union(v.id("users"), v.string())),
    name: v.string(),       
    icon: v.string(),       
    color: v.string(),      
    description: v.optional(v.string()),
    tag: v.optional(v.string()),
    goalId: v.optional(v.id("yearlyGoals")),
    localId: v.optional(v.string()),
  }).index("by_user", ["userId"])
    .index("by_goal", ["goalId"])
    .index("by_tag", ["tag"])
    .index("by_local_id", ["localId"]),

  projectSubCategories: defineTable({
    userId: v.optional(v.union(v.id("users"), v.string())),
    categoryId: v.id("projectCategories"),
    name: v.string(),
    icon: v.string(),
    color: v.string(),
    localId: v.optional(v.string()),
  }).index("by_user", ["userId"])
    .index("by_category", ["categoryId"])
    .index("by_local_id", ["localId"]),

  projects: defineTable({
    userId: v.optional(v.union(v.id("users"), v.string())),
    categoryId: v.optional(v.id("projectCategories")),      
    subCategoryId: v.optional(v.id("projectSubCategories")), 
    name: v.string(),
    description: v.optional(v.string()),
    color: v.string(),      
    icon: v.string(),       
    status: v.optional(v.string()), 
    goalId: v.optional(v.id("yearlyGoals")),
    localId: v.optional(v.string()),
  }).index("by_user", ["userId"])
    .index("by_category", ["categoryId"])
    .index("by_subCategory", ["subCategoryId"])
    .index("by_goal", ["goalId"])
    .index("by_local_id", ["localId"]),

  projectResources: defineTable({
    userId: v.optional(v.union(v.id("users"), v.string())),
    projectId: v.id("projects"),
    type: v.string(),       
    title: v.string(),
    url: v.optional(v.string()),
    note: v.optional(v.string()),
    localId: v.optional(v.string()),
  }).index("by_user", ["userId"])
    .index("by_project", ["projectId"])
    .index("by_local_id", ["localId"]),

  projectChecklists: defineTable({
    userId: v.optional(v.union(v.id("users"), v.string())),
    projectId: v.id("projects"),
    text: v.string(),
    isCompleted: v.boolean(),
    localId: v.optional(v.string()),
  }).index("by_user", ["userId"])
    .index("by_project", ["projectId"])
    .index("by_local_id", ["localId"]),

  taskChecklists: defineTable({
    userId: v.optional(v.union(v.id("users"), v.string())),
    todoId: v.id("todos"),
    text: v.string(),
    isCompleted: v.boolean(),
    localId: v.optional(v.string()),
  }).index("by_todo", ["todoId"])
    .index("by_local_id", ["localId"]),

  yearlyGoals: defineTable({
    userId: v.union(v.id("users"), v.string()),
    year: v.number(),
    month: v.optional(v.number()),
    day: v.optional(v.number()),
    text: v.string(),
    description: v.optional(v.string()),
    category: v.optional(v.string()),
    color: v.optional(v.string()),
    icon: v.optional(v.string()),
    templateId: v.optional(v.string()),
    visualStyleId: v.optional(v.string()),
    milestones: v.optional(
      v.array(
        v.object({
          id: v.string(),
          text: v.string(),
          isCompleted: v.boolean(),
        })
      )
    ),
    order: v.optional(v.number()),
    isCompleted: v.optional(v.boolean()),
    createdAt: v.optional(v.number()),
    categoryId: v.optional(v.id("projectCategories")),
    subCategoryId: v.optional(v.id("projectSubCategories")),
    projectId: v.optional(v.string()),
    tag: v.optional(v.string()),
    hashtags: v.optional(v.array(v.string())),
    localId: v.optional(v.string()),
  })
    .index("by_user_year", ["userId", "year"])
    .index("by_user_year_month", ["userId", "year", "month"])
    .index("by_user_year_month_day", ["userId", "year", "month", "day"])
    .index("by_category", ["categoryId"])
    .index("by_project", ["projectId"])
    .index("by_local_id", ["localId"]),

  yearlyAchievements: defineTable({
    userId: v.union(v.id("users"), v.string()),
    year: v.number(),
    month: v.optional(v.number()),
    day: v.optional(v.number()),
    text: v.string(),
    description: v.optional(v.string()),
    category: v.optional(v.string()),
    color: v.optional(v.string()),
    icon: v.optional(v.string()),
    templateId: v.optional(v.string()),
    visualStyleId: v.optional(v.string()),
    isCompleted: v.optional(v.boolean()),
    createdAt: v.optional(v.number()),
    localId: v.optional(v.string()),
  })
    .index("by_user_year", ["userId", "year"])
    .index("by_user_year_month", ["userId", "year", "month"])
    .index("by_user_year_month_day", ["userId", "year", "month", "day"])
    .index("by_local_id", ["localId"]),

  goalTemplates: defineTable({
    templateId: v.string(),
    name: v.string(),
    nameAr: v.string(),
    description: v.string(),
    descriptionAr: v.string(),
    icon: v.string(),
    badge: v.string(),
    badgeAr: v.string(),
    color: v.string(),
    gradientColors: v.array(v.string()),
    artType: v.string(),
    categories: v.array(
      v.object({
        id: v.string(),
        title: v.string(),
        titleAr: v.string(),
        icon: v.string(),
        color: v.string(),
        description: v.optional(v.string()),
        descriptionAr: v.optional(v.string()),
      })
    ),
    isDefault: v.optional(v.boolean()),
    order: v.number(),
  }).index("by_templateId", ["templateId"]),

  monthlyBlueprints: defineTable({
    userId: v.union(v.id("users"), v.string()),
    year: v.number(),
    month: v.optional(v.number()),
    templateId: v.string(),
    themeTitle: v.string(),
    themeTitleAr: v.optional(v.string()),
    motivationalQuote: v.optional(v.string()),
    motivationalQuoteAr: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_user_year_month", ["userId", "year", "month"])
    .index("by_user_year", ["userId", "year"]),

  categoryItems: defineTable({
    userId: v.optional(v.union(v.id("users"), v.string())),
    categoryId: v.optional(v.id("projectCategories")),
    subCategoryId: v.optional(v.id("projectSubCategories")),
    date: v.optional(v.number()), // For planner day-specific items
    dueDate: v.optional(v.number()), // Optional scheduled clock time on the day timeline
    timerDuration: v.optional(v.number()), // Optional block duration in ms
    listType: v.string(), // 'checklist' | 'bullet' | 'toggle'
    text: v.string(),
    content: v.optional(v.string()), // For toggle expanded content
    isCompleted: v.optional(v.boolean()),
    isExpanded: v.optional(v.boolean()),
    order: v.optional(v.number()),
    localId: v.optional(v.string()),
  }).index("by_category_type", ["categoryId", "listType"])
    .index("by_subCategory_type", ["subCategoryId", "listType"])
    .index("by_date_type", ["date", "listType"])
    .index("by_local_id", ["localId"]),

      // ─── Topic Intelligence ──────────────────────────────────────────────────────────
  
      topicNodes: defineTable({
        userId: v.union(v.id("users"), v.string()),
        name: v.string(),
        displayName: v.string(),
        type: v.union(
          v.literal("hashtag"),
          v.literal("project"),
          v.literal("inferred"),
          v.literal("goal")
        ),
        sourceRef: v.optional(v.union(
          v.id("projectCategories"),
          v.id("projectSubCategories"),
          v.id("projects"),
          v.id("yearlyGoals")
        )),
        totalOccurrences: v.number(),
        activeTodos: v.number(),
        completedTodos: v.number(),
        totalTimeSpent: v.optional(v.number()),
        lastActivityAt: v.number(),
        firstSeenAt: v.number(),
        sentimentScore: v.optional(v.number()),
        momentum: v.optional(v.number()),
        consistency: v.optional(v.number()),
        relatedTopics: v.optional(v.array(v.id("topicNodes"))),
      }).index("by_user", ["userId"])
        .index("by_user_type", ["userId", "type"])
        .index("by_user_last_activity", ["userId", "lastActivityAt"]),

      topicEdges: defineTable({
        userId: v.union(v.id("users"), v.string()),
        fromTopicId: v.id("topicNodes"),
        toTopicId: v.id("topicNodes"),
        edgeType: v.union(
          v.literal("contains"),
          v.literal("co_occurs"),
          v.literal("sequence"),
          v.literal("subtopic"),
          v.literal("conflict")
        ),
        weight: v.number(),
        evidenceCount: v.number(),
      }).index("by_user", ["userId"])
        .index("by_from", ["fromTopicId"])
        .index("by_to", ["toTopicId"]),

      userInsights: defineTable({
        userId: v.union(v.id("users"), v.string()),
        period: v.union(v.literal("day"), v.literal("week"), v.literal("month")),
        periodStart: v.number(),
        periodEnd: v.number(),
        topTopics: v.array(v.object({
          topicId: v.id("topicNodes"),
          name: v.string(),
          activityCount: v.number(),
          completionRate: v.number(),
          timeShare: v.number(),
          trend: v.union(v.literal("up"), v.literal("down"), v.literal("stable")),
        })),
        productivityScore: v.number(),
        peakHours: v.array(v.number()),
        consistencyStreak: v.number(),
        completionVelocity: v.number(),
        stressLevel: v.optional(v.number()),
        satisfactionScore: v.optional(v.number()),
        balanceScore: v.optional(v.number()),
        neglectedTopics: v.array(v.object({
          topicId: v.id("topicNodes"),
          name: v.string(),
          daysSinceActivity: v.number(),
          expectedFrequency: v.string(),
        })),
        overdueCount: v.number(),
        suggestedFocus: v.array(v.object({
          topicId: v.id("topicNodes"),
          name: v.string(),
          reason: v.string(),
          priority: v.union(v.literal("high"), v.literal("medium"), v.literal("low")),
          suggestedAction: v.string(),
        })),
        goalAlignment: v.array(v.object({
          goalId: v.id("yearlyGoals"),
          goalText: v.string(),
          alignedTopicIds: v.array(v.id("topicNodes")),
          progressPercent: v.number(),
        })),
      }).index("by_user_period", ["userId", "period", "periodStart"]),

  // ─── Spongy Agentic Day Orchestration ───────────────────────────────────────

  daySessions: defineTable({
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    startedAt: v.optional(v.number()),
    startSource: v.optional(v.union(v.literal("explicit"), v.literal("implicit"))),
    closedAt: v.optional(v.number()),
    wakeBaselineMins: v.optional(v.number()),
    sleepCutoffMins: v.optional(v.number()),
    morningGapStatus: v.union(
      v.literal("none"),
      v.literal("pending"),
      v.literal("resolved")
    ),
    morningGapFromMs: v.optional(v.number()),
    morningGapToMs: v.optional(v.number()),
    mode: v.union(
      v.literal("normal"),
      v.literal("low_energy"),
      v.literal("day_off_planned"),
      v.literal("day_off_unplanned")
    ),
    streakShieldUsed: v.boolean(),
    avoidanceFlagged: v.boolean(),
    healedYesterday: v.optional(v.boolean()),
    localId: v.optional(v.string()),
  })
    .index("by_user_dayKey", ["userId", "dayKey"])
    .index("by_user", ["userId"])
    .index("by_local_id", ["localId"]),

  activityLogs: defineTable({
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    title: v.string(),
    bucket: v.union(
      v.literal("planned_focus"),
      v.literal("reactive_work"),
      v.literal("rest"),
      v.literal("drift")
    ),
    actor: v.optional(
      v.union(
        v.literal("spongy"),
        v.literal("goals"),
        v.literal("spaces"),
        v.literal("streak"),
        v.literal("user")
      )
    ),
    startTime: v.optional(v.number()),
    endTime: v.optional(v.number()),
    durationMs: v.number(),
    isFuzzyDuration: v.boolean(),
    parallelLaneGroupId: v.optional(v.string()),
    parentEnvelopeId: v.optional(v.id("activityLogs")),
    source: v.union(
      v.literal("voice"),
      v.literal("chat"),
      v.literal("timer"),
      v.literal("auto_app"),
      v.literal("manual")
    ),
    linkedTodoId: v.optional(v.id("todos")),
    linkedProjectId: v.optional(v.id("projects")),
    linkedCategoryId: v.optional(v.id("projectCategories")),
    linkedSubCategoryId: v.optional(v.id("projectSubCategories")),
    linkedGoalId: v.optional(v.id("yearlyGoals")),
    linkStatus: v.union(
      v.literal("none"),
      v.literal("suggested"),
      v.literal("confirmed"),
      v.literal("explicit")
    ),
    suggestedEntityName: v.optional(v.string()),
    suggestedEntityKind: v.optional(
      v.union(
        v.literal("project"),
        v.literal("category"),
        v.literal("subcategory"),
        v.literal("goal")
      )
    ),
    autoCompletedAt: v.optional(v.number()),
    reconciledFromDriftMs: v.optional(v.number()),
    undoBatchId: v.optional(v.string()),
    isCompleted: v.optional(v.boolean()),
    isDeleted: v.optional(v.boolean()),
    localId: v.optional(v.string()),
  })
    .index("by_user_dayKey", ["userId", "dayKey"])
    .index("by_user", ["userId"])
    .index("by_undo_batch", ["undoBatchId"])
    .index("by_local_id", ["localId"]),

  spongyWidgets: defineTable({
    userId: v.union(v.id("users"), v.string()),
    widgetType: v.string(),
    title: v.string(),
    scope: v.union(v.literal("day"), v.literal("pinned")),
    dayKey: v.optional(v.string()),
    pinToNormal: v.boolean(),
    order: v.number(),
    configJson: v.string(),
    isHidden: v.boolean(),
    localId: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_user_dayKey", ["userId", "dayKey"])
    .index("by_user_scope", ["userId", "scope"])
    .index("by_local_id", ["localId"]),

  spongyMemories: defineTable({
    userId: v.union(v.id("users"), v.string()),
    kind: v.union(
      v.literal("wake_baseline"),
      v.literal("sleep_cutoff"),
      v.literal("rest_day"),
      v.literal("priority"),
      v.literal("rule"),
      v.literal("preference"),
      v.literal("fact")
    ),
    key: v.string(),
    value: v.string(),
    source: v.union(
      v.literal("intro"),
      v.literal("conversation"),
      v.literal("inferred")
    ),
    isUserConfirmed: v.boolean(),
    updatedAt: v.number(),
    localId: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_user_key", ["userId", "key"])
    .index("by_local_id", ["localId"]),

  spongyMessages: defineTable({
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    role: v.union(v.literal("user"), v.literal("spongy")),
    text: v.string(),
    audioStorageId: v.optional(v.id("_storage")),
    transcript: v.optional(v.string()),
    recordedAt: v.number(),
    syncStatus: v.union(
      v.literal("queued_offline"),
      v.literal("processing"),
      v.literal("applied"),
      v.literal("failed")
    ),
    receiptItems: v.optional(
      v.array(
        v.object({
          id: v.string(),
          kind: v.string(),
          summary: v.string(),
          targetId: v.optional(v.string()),
          targetPanel: v.optional(v.string()),
          panelLabel: v.optional(v.string()),
          targetDayKey: v.optional(v.string()),
          targetTimeMs: v.optional(v.number()),
          undone: v.boolean(),
          canUndo: v.boolean(),
          undoSnapshot: v.optional(v.string()),
        })
      )
    ),
    toolTrace: v.optional(
      v.array(
        v.object({
          tool: v.string(),
          ok: v.boolean(),
          targetId: v.optional(v.string()),
          summary: v.string(),
        })
      )
    ),
    suggestedLinks: v.optional(
      v.array(
        v.object({
          id: v.string(),
          activityLogId: v.optional(v.string()),
          entityKind: v.string(),
          entityId: v.optional(v.string()),
          entityName: v.string(),
          matchCount: v.optional(v.number()),
          resolved: v.optional(v.boolean()),
        })
      )
    ),
    overlapChoice: v.optional(
      v.object({
        newLogId: v.string(),
        existingLogId: v.string(),
        resolvedMode: v.optional(v.union(v.literal("trim"), v.literal("keep_both"))),
      })
    ),
    pendingPlan: v.optional(
      v.object({
        status: v.union(
          v.literal("pending"),
          v.literal("confirmed"),
          v.literal("cancelled"),
          v.literal("superseded")
        ),
        transcript: v.string(),
        actions: v.array(
          v.object({
            id: v.string(),
            tool: v.string(),
            argsJson: v.string(),
            kind: v.string(),
            title: v.string(),
            detail: v.string(),
            warning: v.optional(v.string()),
          })
        ),
      })
    ),
    localId: v.optional(v.string()),
  })
    .index("by_user_dayKey", ["userId", "dayKey"])
    .index("by_user", ["userId"])
    .index("by_local_id", ["localId"]),

  pushTokens: defineTable({
    userId: v.union(v.id("users"), v.string()),
    token: v.string(),
    platform: v.string(), // "ios" | "android" | "web"
    deviceName: v.optional(v.string()),
    timezoneOffsetMins: v.optional(v.number()),
    timezone: v.optional(v.string()),
    isActive: v.boolean(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_token", ["token"]),

  notificationEvents: defineTable({
    userId: v.union(v.id("users"), v.string()),
    kind: v.string(), // "adaptive_nudge" | "streak_rescue" | "timer_done" | "reminder" | "overdue" | "runaway_timer"
    action: v.union(
      v.literal("sent"),
      v.literal("opened"),
      v.literal("dismissed"),
      v.literal("action_tapped"),
      v.literal("suppressed")
    ),
    actionId: v.optional(v.string()),
    taskId: v.optional(v.string()),
    localHour: v.number(),
    dayKey: v.string(),
    reason: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user_and_createdAt", ["userId", "createdAt"])
    .index("by_user_and_dayKey", ["userId", "dayKey"]),
    });
