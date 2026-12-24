import { v } from "convex/values";
import { action, mutation, query } from "./_generated/server";
import { api } from "./_generated/api";

/**
 * Seed Template Definitions for Goals
 */
export const SEED_TEMPLATES = [
  {
    templateId: "life_pillars",
    name: "Life Pillars & Balance",
    nameAr: "ركائز الحياة والتوازن",
    description: "Holistic monthly growth across career, health, mind, and personal wealth.",
    descriptionAr: "نمو متوازن وشامل يشمل المسار المهني، الصحة، الفكر، والمالية الشخصية.",
    icon: "layers-outline",
    badge: "Popular",
    badgeAr: "الأكثر اختياراً",
    bg: "#EDE8DB",
    ink: "#1E1B18",
    accent: "#EA580C",
    accentSecondary: "#C2410C",
    color: "#EA580C",
    gradientColors: ["#EDE8DB", "#EA580C"],
    artType: "halfCircles",
    order: 1,
    isDefault: true,
    categories: [
      {
        id: "career_tech",
        title: "Career & Projects",
        titleAr: "العمل والمشاريع",
        icon: "briefcase-outline",
        color: "#2563EB",
        description: "Core career milestones, shipped deliverables, and technical execution.",
        descriptionAr: "أهم الإنجازات المهنية، تسليم المشاريع، والأداء التقني.",
      },
      {
        id: "health_vitality",
        title: "Health & Vitality",
        titleAr: "الصحة واللياقة",
        icon: "fitness-outline",
        color: "#059669",
        description: "Physical workout targets, nutrition habits, and mental endurance.",
        descriptionAr: "أهداف التمارين الرياضية، التغذية الصحية، والنوم والنشاط.",
      },
      {
        id: "mind_learning",
        title: "Mind & Learning",
        titleAr: "الفكر والتعلم",
        icon: "book-outline",
        color: "#7C3AED",
        description: "Books to read, skills to acquire, and mental mastery.",
        descriptionAr: "الكتب المقروءة، المهارات الجديدة، وتوسيع المدارك.",
      },
      {
        id: "wealth_finance",
        title: "Finance & Wealth",
        titleAr: "المالية والاستثمار",
        icon: "wallet-outline",
        color: "#D97706",
        description: "Savings targets, smart budgeting, and investment tracking.",
        descriptionAr: "أهداف الادخار، ضبط الميزانية، والاستثمارات الذكية.",
      },
    ],
  },
  {
    templateId: "okr_engine",
    name: "OKR Ambition Engine",
    nameAr: "محرك الأهداف والنتائج (OKR)",
    description: "High-impact qualitative Objectives paired with quantifiable Key Results.",
    descriptionAr: "أهداف طموحة وواضحة مقترنة بنتائج رئيسية قابلة للقياس والتقييم.",
    icon: "speedometer-outline",
    badge: "Strategic",
    badgeAr: "استراتيجي",
    bg: "#C7D2FE",
    ink: "#1E1B4B",
    accent: "#4F46E5",
    accentSecondary: "#4338CA",
    color: "#4F46E5",
    gradientColors: ["#C7D2FE", "#4F46E5"],
    artType: "rings",
    order: 2,
    categories: [
      {
        id: "objective_1",
        title: "Objective 1: Prime Breakthrough",
        titleAr: "الهدف 1: الإنجاز الأكبر",
        icon: "trophy-outline",
        color: "#4F46E5",
        description: "The single most impactful objective that transforms this month.",
        descriptionAr: "الهدف الأهم والتحولي لهذا الشهر.",
      },
      {
        id: "objective_2",
        title: "Objective 2: Scale & Output",
        titleAr: "الهدف 2: الإنتاجية والتوسع",
        icon: "rocket-outline",
        color: "#7C3AED",
        description: "Scaling capacity, delivering major outputs, and building momentum.",
        descriptionAr: "مضاعفة الإنتاج وتسليم الأعمال ذات التأثير العالي.",
      },
      {
        id: "objective_3",
        title: "Objective 3: Foundation & Mastery",
        titleAr: "الهدف 3: الأساسيات والتمكين",
        icon: "shield-checkmark-outline",
        color: "#059669",
        description: "Strengthening core habits, health, and operational excellence.",
        descriptionAr: "تعزيز العادات الأساسية والصحة واستقرار الأداء.",
      },
    ],
  },
  {
    templateId: "weekly_sprint",
    name: "4-Week Sprint Roadmap",
    nameAr: "خارطة طريق الأسابيع الأربعة",
    description: "Decompose the month into 4 phased, actionable execution sprints.",
    descriptionAr: "تقسيم الشهر إلى 4 مراحل وتحديات أسبوعية واضحة ومترابطة.",
    icon: "calendar-outline",
    badge: "Agile",
    badgeAr: "مراحل أسبوعية",
    bg: "#86EFAC",
    ink: "#052E16",
    accent: "#15803D",
    accentSecondary: "#166534",
    color: "#15803D",
    gradientColors: ["#86EFAC", "#15803D"],
    artType: "stripes",
    order: 3,
    categories: [
      {
        id: "week_1",
        title: "Week 1: Setup & Kickoff",
        titleAr: "الأسبوع 1: التأسيس والانطلاق",
        icon: "flag-outline",
        color: "#059669",
        description: "Clarify scope, establish routines, and complete initial quick wins.",
        descriptionAr: "تجهيز المتطلبات، ترتيب الروتين، وتحقيق أولى المكاسب السريعة.",
      },
      {
        id: "week_2",
        title: "Week 2: Deep Build & Momentum",
        titleAr: "الأسبوع 2: البناء والزخم",
        icon: "construct-outline",
        color: "#2563EB",
        description: "Heavy lifting on core milestones and aggressive progress.",
        descriptionAr: "تنفيذ المهام المعقدة والتسارع في الإنجاز.",
      },
      {
        id: "week_3",
        title: "Week 3: Quality & Polish",
        titleAr: "الأسبوع 3: الصقل والتجويد",
        icon: "sparkles-outline",
        color: "#7C3AED",
        description: "Refining details, testing outputs, and fixing bottlenecks.",
        descriptionAr: "معالجة العقبات وصقل جودة المخرجات.",
      },
      {
        id: "week_4",
        title: "Week 4: Final Sprint & Review",
        titleAr: "الأسبوع 4: الحسم والمراجعة",
        icon: "checkmark-done-circle-outline",
        color: "#EA580C",
        description: "Crossing the finish line, celebrating wins, and retrospective analysis.",
        descriptionAr: "إنهاء التسليم، قياس النتائج، والاحتفال بالإنجاز.",
      },
    ],
  },
  {
    templateId: "atomic_habits",
    name: "Atomic Keystone Systems",
    nameAr: "منظومة العادات الذرية",
    description: "Focus on identity-based keystone habits and strict anti-goals boundaries.",
    descriptionAr: "التركيز على بناء الهوية عبر عادات يومية حاسمة وتجنب مشتتات التركيز.",
    icon: "infinite-outline",
    badge: "Habit System",
    badgeAr: "بناء العادات",
    bg: "#FED7AA",
    ink: "#431407",
    accent: "#EA580C",
    accentSecondary: "#C2410C",
    color: "#EA580C",
    gradientColors: ["#FED7AA", "#EA580C"],
    artType: "grid",
    order: 4,
    categories: [
      {
        id: "keystone_deliverable",
        title: "Prime Monthly Outcome",
        titleAr: "المخرج الأساسي للشهر",
        icon: "star-outline",
        color: "#EA580C",
        description: "The single milestone or project that anchors this month's identity.",
        descriptionAr: "الإنجاز الملموس الذي يمثل عنوان الشهر وهدفه الأكبر.",
      },
      {
        id: "daily_habits",
        title: "Daily Keystone Rituals",
        titleAr: "العادات اليومية الحاكمة",
        icon: "flame-outline",
        color: "#D97706",
        description: "Non-negotiable daily rituals that compound into victory.",
        descriptionAr: "الطقوس اليومية الثابتة التي تصنع الفرق التراكمي.",
      },
      {
        id: "anti_goals",
        title: "Anti-Goals & Boundaries",
        titleAr: "الممنوعات والحدود الذكية",
        icon: "close-circle-outline",
        color: "#E11D48",
        description: "Distractions and traps strictly eliminated this month.",
        descriptionAr: "المشتتات والسلوكيات السلبية التي ستتجنبها تماماً.",
      },
    ],
  },
  {
    templateId: "balance_wheel",
    name: "8-Dimension Life Wheel",
    nameAr: "عجلة الحياة (8 أبعاد)",
    description: "Complete harmony across mind, body, wealth, craft, and soul.",
    descriptionAr: "تناغم وتكامل تام يشمل الصحة، الفكر، العلاقات، والعمل.",
    icon: "disc-outline",
    badge: "Harmonious",
    badgeAr: "تكامل شامل",
    bg: "#DDD6FE",
    ink: "#2E1065",
    accent: "#7C3AED",
    accentSecondary: "#9333EA",
    color: "#7C3AED",
    gradientColors: ["#DDD6FE", "#7C3AED"],
    artType: "dualDiscs",
    order: 5,
    categories: [
      {
        id: "craft_career",
        title: "Craft & Career",
        titleAr: "المهنة والعمل",
        icon: "laptop-outline",
        color: "#2563EB",
      },
      {
        id: "vitality_body",
        title: "Vitality & Body",
        titleAr: "اللياقة والبدن",
        icon: "heart-outline",
        color: "#059669",
      },
      {
        id: "intellect_soul",
        title: "Intellect & Soul",
        titleAr: "الفكر والروح",
        icon: "sunny-outline",
        color: "#7C3AED",
      },
      {
        id: "social_relationships",
        title: "Relationships & Community",
        titleAr: "العلاقات والمجتمع",
        icon: "people-outline",
        color: "#DB2777",
      },
    ],
  },
  {
    templateId: "project_launch",
    name: "Deep Work & Launch",
    nameAr: "العمل العميق وإطلاق المشاريع",
    description: "Zero fluff. Laser focus on finishing and shipping an ambitious build.",
    descriptionAr: "تركيز فائق بدون تشتت لإنهاء وإطلاق مشروع أو منتج محدد.",
    icon: "hammer-outline",
    badge: "High Intensity",
    badgeAr: "تركيز عالي",
    bg: "#334155",
    ink: "#F8FAFC",
    accent: "#38BDF8",
    accentSecondary: "#0284C7",
    color: "#38BDF8",
    gradientColors: ["#334155", "#38BDF8"],
    artType: "curves",
    order: 6,
    categories: [
      {
        id: "core_scope",
        title: "Scope & Core MVP",
        titleAr: "نطاق العمل والنسخة الأساسية",
        icon: "cube-outline",
        color: "#0284C7",
      },
      {
        id: "qa_polish",
        title: "QA, Polish & Details",
        titleAr: "الجودة والصقل والتفاصيل",
        icon: "sparkles-outline",
        color: "#7C3AED",
      },
      {
        id: "launch_reach",
        title: "Launch & Go-to-Market",
        titleAr: "الإطلاق والنشر",
        icon: "megaphone-outline",
        color: "#EA580C",
      },
    ],
  },
  {
    templateId: "health_vitality_peak",
    name: "Peak Health & Energy",
    nameAr: "قمة اللياقة والطاقة البدنية",
    description: "Biohacking, nutrition discipline, endurance training, and deep rest.",
    descriptionAr: "اللياقة البدنية العالية، الانضباط الغذائي، والنشاط والحيوية.",
    icon: "fitness-outline",
    badge: "Vitality",
    badgeAr: "صحة وطاقة",
    bg: "#6EE7B7",
    ink: "#022C22",
    accent: "#059669",
    accentSecondary: "#047857",
    color: "#059669",
    gradientColors: ["#6EE7B7", "#059669"],
    artType: "waves",
    order: 7,
    categories: [
      {
        id: "workout_targets",
        title: "Workouts & Endurance",
        titleAr: "التمارين والتحمل",
        icon: "barbell-outline",
        color: "#059669",
      },
      {
        id: "nutrition_fuel",
        title: "Nutrition & Hydration",
        titleAr: "التغذية والترطيب",
        icon: "nutrition-outline",
        color: "#15803D",
      },
      {
        id: "recovery_sleep",
        title: "Sleep & Mind Recovery",
        titleAr: "النوم والتعافي الذهني",
        icon: "moon-outline",
        color: "#0D9488",
      },
    ],
  },
  {
    templateId: "wealth_finance_mastery",
    name: "Wealth & Finance Mastery",
    nameAr: "إدارة الثروة والمالية الذكية",
    description: "Financial discipline, savings targets, revenue goals, and asset allocation.",
    descriptionAr: "الانضباط المالي، أهداف الادخار، زيادة الدخل، والاستثمار.",
    icon: "cash-outline",
    badge: "Financial",
    badgeAr: "مالية واستثمار",
    bg: "#FDE047",
    ink: "#1C1917",
    accent: "#2563EB",
    accentSecondary: "#EAB308",
    color: "#2563EB",
    gradientColors: ["#FDE047", "#2563EB"],
    artType: "sunRays",
    order: 8,
    categories: [
      {
        id: "savings_invest",
        title: "Savings & Investments",
        titleAr: "الادخار والاستثمار",
        icon: "wallet-outline",
        color: "#2563EB",
      },
      {
        id: "income_streams",
        title: "Income & Revenue Goals",
        titleAr: "مصادر الدخل والنمو",
        icon: "trending-up-outline",
        color: "#059669",
      },
      {
        id: "budget_control",
        title: "Budget Optimization",
        titleAr: "ترشيد المصروفات والميزانية",
        icon: "pie-chart-outline",
        color: "#D97706",
      },
    ],
  },
];

/**
 * Clean LLM response helper
 */
function cleanJsonOutput(text: string): string {
  if (!text) return "{}";
  let cleaned = text;
  cleaned = cleaned.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "");
  cleaned = cleaned.replace(/<thought>[\s\S]*?(?:<\/thought>|$)/gi, "");
  cleaned = cleaned.replace(/<reasoning>[\s\S]*?(?:<\/reasoning>|$)/gi, "");

  const jsonMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (jsonMatch && jsonMatch[1]) {
    cleaned = jsonMatch[1].trim();
  } else {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace >= firstBrace) {
      cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }
  }
  return cleaned.trim();
}

/**
 * Robust Multi-Provider LLM Caller for Goals.
 * Mirrors the proven live model chain used by the Spongy orchestrator:
 * fast Gemini lite models first (hard timeout per attempt), Groq as fallback.
 */
async function callLLMForGoals(systemPrompt: string, userPrompt: string): Promise<string> {
  const groqApiKey = process.env.GROQ_API_KEY;
  const geminiApiKey = process.env.GEMINI_API_KEY;

  const enforcedSystem = `${systemPrompt}\n\nSTRICT INSTRUCTION: Output ONLY valid raw JSON without markdown code fences or conversational text.`;

  // Hard total budget so the mobile client never hangs waiting on a dead model.
  const startedAt = Date.now();
  const totalBudgetMs = 22000;
  const remainingMs = () => Math.max(0, totalBudgetMs - (Date.now() - startedAt));

  // 1. Primary: fast Gemini lite models (measured ~1-5s, JSON mode)
  if (geminiApiKey) {
    const geminiModels = [
      { name: "gemini-3.1-flash-lite", thinking: false },
      { name: "gemini-3.5-flash-lite", thinking: true },
      { name: "gemini-flash-lite-latest", thinking: false },
    ];
    for (const { name: model, thinking } of geminiModels) {
      if (remainingMs() < 1200) break;
      try {
        const generationConfig: Record<string, any> = {
          responseMimeType: "application/json",
          temperature: 0.25,
        };
        if (thinking) {
          generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
        }
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: enforcedSystem }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig,
            }),
            signal: AbortSignal.timeout(Math.min(9000, remainingMs() || 9000)),
          }
        );

        if (res.ok) {
          const data = await res.json();
          const parts = data.candidates?.[0]?.content?.parts;
          const text = Array.isArray(parts)
            ? parts
                .filter((p: any) => !p.thought)
                .map((p: any) => p.text || "")
                .join("")
            : "";
          if (text && text.trim()) {
            return cleanJsonOutput(text);
          }
        } else {
          console.warn(`Gemini ${model} goal call failed:`, res.status);
        }
      } catch (err) {
        console.warn(`Gemini ${model} failed for goal generation:`, err);
      }
    }
  }

  // 2. Fallback: Groq live models
  if (groqApiKey) {
    const groqModels = [
      "openai/gpt-oss-120b",
      "qwen/qwen3.8-27b",
      "llama-3.3-70b-versatile",
    ];

    for (const model of groqModels) {
      if (remainingMs() < 1200) break;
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
              { role: "system", content: enforcedSystem },
              { role: "user", content: userPrompt },
            ],
            temperature: 0.2,
            response_format: { type: "json_object" },
          }),
          signal: AbortSignal.timeout(Math.min(8000, remainingMs() || 8000)),
        });

        if (res.ok) {
          const data = await res.json();
          const content = data.choices?.[0]?.message?.content;
          if (content && content.trim()) {
            return cleanJsonOutput(content);
          }
        } else {
          console.warn(`Groq ${model} goal call failed:`, res.status);
        }
      } catch (err) {
        console.warn(`Groq ${model} failed for goal generation:`, err);
      }
    }
  }

  throw new Error("Could not generate goals plan: No LLM service responded successfully.");
}

// ─── Queries & Mutations ───────────────────────────────────────────────────

/**
 * Get all available goal templates from database.
 */
export const getTemplates = query({
  args: {},
  handler: async (ctx) => {
    const templates = await ctx.db.query("goalTemplates").collect();
    if (templates.length === 0) {
      return SEED_TEMPLATES;
    }
    return templates.sort((a, b) => a.order - b.order);
  },
});

/**
 * Seed or update the template database.
 */
export const seedTemplates = mutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db.query("goalTemplates").collect();
    const existingMap = new Map(existing.map((t) => [t.templateId, t._id]));

    for (const item of SEED_TEMPLATES) {
      if (existingMap.has(item.templateId)) {
        await ctx.db.patch(existingMap.get(item.templateId)!, item);
      } else {
        await ctx.db.insert("goalTemplates", item);
      }
    }
    return { success: true, count: SEED_TEMPLATES.length };
  },
});

/**
 * Get Blueprint theme & meta for a given user/year/month (or annual if month is omitted).
 */
export const getMonthlyBlueprint = query({
  args: {
    userId: v.union(v.id("users"), v.string()),
    year: v.number(),
    month: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (args.month !== undefined) {
      return await ctx.db
        .query("monthlyBlueprints")
        .withIndex("by_user_year_month", (q) =>
          q.eq("userId", args.userId).eq("year", args.year).eq("month", args.month)
        )
        .first();
    } else {
      const allForYear = await ctx.db
        .query("monthlyBlueprints")
        .withIndex("by_user_year", (q) =>
          q.eq("userId", args.userId).eq("year", args.year)
        )
        .collect();
      return allForYear.find((b) => b.month === undefined) || null;
    }
  },
});

/**
 * Generate Structured Monthly or Annual Goals Plan with AI.
 */
export const generateMonthlyPlan = action({
  args: {
    userPrompt: v.string(),
    templateId: v.string(),
    month: v.optional(v.number()),
    year: v.number(),
    language: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isArabic = args.language === "ar";
    const isYearly = args.month === undefined;
    
    // 1. Resolve template metadata
    const templates: any[] = await ctx.runQuery(api.aiGoals.getTemplates, {});
    const template = templates.find((t) => t.templateId === args.templateId) || templates[0] || SEED_TEMPLATES[0];

    const categorySpecs = template.categories
      .map(
        (c: any) =>
          `- ID: "${c.id}" | Title: "${isArabic ? c.titleAr || c.title : c.title}" | Description: "${
            isArabic ? c.descriptionAr || c.description || "" : c.description || ""
          }"`
      )
      .join("\n");

    const targetPeriodText = isYearly
      ? `Full Year ${args.year} (Annual Vision & Grand Milestones)`
      : `Month index ${args.month} (0=Jan..11=Dec), Year ${args.year}`;

    const systemPrompt = `You are an elite productivity strategist and goal architect.
Your mission is to transform the user's stated goals into a clear, realistic, and inspiring ${
      isYearly ? "Annual Blueprint" : "Monthly Blueprint"
    } organized using the chosen framework archetype.

======================================================================
CRITICAL PRINCIPLE — USER INPUT IS THE ONLY SOURCE OF TRUTH:
1. Base all goals and milestones EXCLUSIVELY on what the user explicitly specified.
2. NEVER invent, hallucinate, or force unrelated life categories. For example:
   - If the user talks about coding or building an app, DO NOT invent health courses, financial goals, or random hobbies.
   - If the user talks about fitness, DO NOT invent software or business goals.
   - NEVER add generic filler topics that the user never asked for.
3. If the user only specified ONE goal, generate goals ONLY for that specific topic. Break that single goal down into smart, actionable milestones.
4. If the user specified MULTIPLE goals, generate goals covering only those specific stated goals.
======================================================================

Selected Framework Archetype: "${template.name}" (${template.description})
Target Period: ${targetPeriodText}
Language: ${isArabic ? "Arabic (العربية الفصحى)" : "English"}

Framework Category Reference:
${categorySpecs}

Strict JSON Output Schema:
{
  "themeTitle": "${isYearly ? "Short 3-6 word grand annual motto" : "Short 3-6 word punchy theme"}",
  "motivationalQuote": "A memorable 1-sentence driving principle directly relevant to user's goals",
  "sections": [
    {
      "categoryId": "Matching category ID from framework or a clean snake_case ID matching user's topic",
      "title": "Category title in ${isArabic ? "Arabic" : "English"}",
      "goals": [
        {
          "text": "Specific, actionable, outcome-driven goal statement directly matching user's input",
          "description": "Optional 1-sentence context or definition of done",
          "milestones": [
            "Actionable milestone / sub-step 1",
            "Actionable milestone / sub-step 2",
            "Actionable milestone / sub-step 3"
          ]
        }
      ]
    }
  ]
}`;

    const userContent = `User Aspirations & Goals for ${isYearly ? `Year ${args.year}` : `Month ${(args.month ?? 0) + 1}, ${args.year}`}:
"""
${args.userPrompt.trim()}
"""

Format these exact goals into the "${template.name}" framework JSON now.`;

    const rawJson = await callLLMForGoals(systemPrompt, userContent);
    const parsed = JSON.parse(rawJson);

    return {
      templateId: template.templateId,
      templateName: isArabic ? template.nameAr || template.name : template.name,
      themeTitle: parsed.themeTitle || (isArabic ? (isYearly ? `رؤية عام ${args.year}` : "خطة الشهر الطموحة") : (isYearly ? `${args.year} Annual Vision` : "Monthly Focus Blueprint")),
      motivationalQuote: parsed.motivationalQuote || "",
      sections: parsed.sections || [],
    };
  },
});

/**
 * Refine an existing generated plan through conversation.
 */
export const refineMonthlyPlan = action({
  args: {
    currentPlanJson: v.string(),
    instruction: v.string(),
    language: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isArabic = args.language === "ar";
    const systemPrompt = `You are an elite productivity strategist.
The user has an existing goals blueprint and wants to tweak or refine it based on their instructions.

Language: ${isArabic ? "Arabic (العربية الفصحى)" : "English"}

CRITICAL RULES:
1. Apply the user's requested adjustments to the existing goals and milestones.
2. Strictly maintain the user's focused scope — NEVER invent unrelated life domains, medical courses, or generic filler.
3. Output ONLY the updated valid JSON matching the identical schema:
   {
     "themeTitle": "...",
     "motivationalQuote": "...",
     "sections": [
       {
         "categoryId": "...",
         "title": "...",
         "goals": [
           {
             "text": "...",
             "description": "...",
             "milestones": ["..."]
           }
         ]
       }
     ]
   }`;

    const userPrompt = `Existing Plan:
${args.currentPlanJson}

Refinement Instruction:
"""
${args.instruction}
"""

Return the refined JSON now.`;

    const rawJson = await callLLMForGoals(systemPrompt, userPrompt);
    return JSON.parse(rawJson);
  },
});

/**
 * Save / Apply Generated Blueprint & Goals to Database in batch.
 */
export const saveMonthlyBlueprint = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    year: v.number(),
    month: v.optional(v.number()),
    templateId: v.string(),
    themeTitle: v.string(),
    motivationalQuote: v.optional(v.string()),
    goals: v.array(
      v.object({
        text: v.string(),
        description: v.optional(v.string()),
        category: v.optional(v.string()),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
        milestones: v.optional(
          v.array(
            v.object({
              id: v.string(),
              text: v.string(),
              isCompleted: v.boolean(),
            })
          )
        ),
      })
    ),
    achievements: v.optional(
      v.array(
        v.object({
          text: v.string(),
          description: v.optional(v.string()),
          category: v.optional(v.string()),
          color: v.optional(v.string()),
        })
      )
    ),
  },
  handler: async (ctx, args) => {
    let existingBlueprint = null;
    if (args.month !== undefined) {
      existingBlueprint = await ctx.db
        .query("monthlyBlueprints")
        .withIndex("by_user_year_month", (q) =>
          q.eq("userId", args.userId).eq("year", args.year).eq("month", args.month)
        )
        .first();
    } else {
      const allForYear = await ctx.db
        .query("monthlyBlueprints")
        .withIndex("by_user_year", (q) =>
          q.eq("userId", args.userId).eq("year", args.year)
        )
        .collect();
      existingBlueprint = allForYear.find((b) => b.month === undefined) || null;
    }

    if (existingBlueprint) {
      await ctx.db.patch(existingBlueprint._id, {
        templateId: args.templateId,
        themeTitle: args.themeTitle,
        motivationalQuote: args.motivationalQuote,
        updatedAt: Date.now(),
      });
    } else {
      await ctx.db.insert("monthlyBlueprints", {
        userId: args.userId,
        year: args.year,
        month: args.month,
        templateId: args.templateId,
        themeTitle: args.themeTitle,
        motivationalQuote: args.motivationalQuote,
        updatedAt: Date.now(),
      });
    }

    const now = Date.now();
    for (let i = 0; i < args.goals.length; i++) {
      const g = args.goals[i];
      await ctx.db.insert("yearlyGoals", {
        userId: args.userId,
        year: args.year,
        month: args.month,
        text: g.text,
        description: g.description,
        category: g.category,
        color: g.color,
        icon: g.icon,
        templateId: args.templateId,
        visualStyleId: "default",
        milestones: g.milestones,
        order: i,
        isCompleted: false,
        createdAt: now + i,
      });
    }

    if (args.achievements && args.achievements.length > 0) {
      for (let j = 0; j < args.achievements.length; j++) {
        const a = args.achievements[j];
        await ctx.db.insert("yearlyAchievements", {
          userId: args.userId,
          year: args.year,
          month: args.month,
          text: a.text,
          description: a.description,
          category: a.category,
          color: a.color,
          visualStyleId: "default",
          isCompleted: false,
          createdAt: now + j,
        });
      }
    }

    return {
      success: true,
      addedGoals: args.goals.length,
      addedAchievements: args.achievements ? args.achievements.length : 0,
    };
  },
});

/**
 * Visual Layout Registry for Goal Cards (Section 11-13).
 */
export const GOAL_VISUAL_TEMPLATES = [
  {
    frameworkId: "roadmap",
    name: "Sequential Roadmap",
    nameAr: "خارطة طريق مرحلية",
    description: "Step-by-step progress rail with chronological milestone nodes.",
    descriptionAr: "مسار مرحلي متتابع مع نقاط إنجاز مرتبطة بخط تقدم.",
    icon: "git-commit-outline",
    badge: "Structured",
    badgeAr: "منظم ومرحلي",
    color: "#2563EB",
  },
  {
    frameworkId: "checklist",
    name: "Executive Checklist",
    nameAr: "قائمة مهام تنفيذية",
    description: "Crisp checkboxes with strikethrough and completion counter.",
    descriptionAr: "مربعات تحقق واضحة وسريعة مع عداد إنجاز تفاعلي.",
    icon: "checkbox-outline",
    badge: "Direct",
    badgeAr: "مباشر وسريع",
    color: "#059669",
  },
  {
    frameworkId: "metric",
    name: "Target Gauge & Counter",
    nameAr: "مؤشر أداء رقمي",
    description: "Horizontal progress gauge, percentage pill, and target fraction.",
    descriptionAr: "مؤشر قياس أفقي، نسبة مئوية، وعداد كسري للنتائج الرقمية.",
    icon: "speedometer-outline",
    badge: "Quantifiable",
    badgeAr: "رقمي ومقاس",
    color: "#D97706",
  },
  {
    frameworkId: "sprint",
    name: "High-Energy Sprint",
    nameAr: "سبرنت تركيز مكثف",
    description: "Time-boxed focus card with intensity accent and sprint badge.",
    descriptionAr: "بطاقة إنجاز سريعة ومكثفة مع شارة سبرنت وأولوية زمنية.",
    icon: "flash-outline",
    badge: "High Tempo",
    badgeAr: "زخم عالٍ",
    color: "#EA580C",
  },
  {
    frameworkId: "pillar",
    name: "Deep Focus Pillar",
    nameAr: "ركيزة التركيز الاستراتيجي",
    description: "Strategic pillar card with colored focus spine and foundational sub-habits.",
    descriptionAr: "بطاقة استراتيجية راقية للأهداف المحورية والعادات التأسيسية الكبرى.",
    icon: "shield-checkmark-outline",
    badge: "Strategic",
    badgeAr: "استراتيجي",
    color: "#8B5CF6",
  },
];

/**
 * Detects generic category names that must never be assigned to goals.
 */
export function isGenericCategory(name?: string): boolean {
  const lower = (name || "").trim().toLowerCase();
  return (
    !lower ||
    lower === "general" ||
    lower === "general goals" ||
    lower === "goals" ||
    lower === "miscellaneous" ||
    lower === "other" ||
    lower === "personal" ||
    lower === "عام" ||
    lower === "عامة" ||
    lower === "أهداف عامة" ||
    lower === "أهداف"
  );
}

/**
 * Derives a domain-specific category from user text.
 */
export function deriveCategoryFromIntent(text: string, isArabic = false): string {
  const t = (text || "").toLowerCase();

  // Software / Mobile / Web / Coding / Engineering
  if (/flutter|react|react-native|mobile|app|code|coding|developer|software|programming|python|javascript|typescript|backend|frontend|api|convex|database|web|ai|model|llm|dev|git|linux|deploy/i.test(t)) {
    return isArabic ? "تطوير البرمجيات والتطبيقات" : "Software & App Development";
  }

  // Health / Fitness / Sports / Gym / Diet
  if (/gym|run|running|fitness|health|workout|diet|exercise|marathon|weight|cardio|sleep|water|muscle|training|nutrition/i.test(t)) {
    return isArabic ? "الصحة واللياقة البدنية" : "Health & Physical Fitness";
  }

  // Learning / Reading / Education / Languages / Study
  if (/learn|study|read|book|course|language|english|german|spanish|french|exam|certification|degree|research|ielts|toefl|lecture/i.test(t)) {
    return isArabic ? "التعلم وتطوير المهارات" : "Learning & Skill Growth";
  }

  // Finance / Wealth / Investment / Savings / Business / Money
  if (/save|saving|money|finance|financial|invest|investment|budget|crypto|stock|income|revenue|profit|business|dollar|usd|egp|funds/i.test(t)) {
    return isArabic ? "المالية والاستثمار" : "Finance & Wealth Building";
  }

  // Career / Professional / Work / Job
  if (/job|career|work|promotion|client|freelance|portfolio|resume|interview|leadership|team|manager|client|sales|marketing/i.test(t)) {
    return isArabic ? "المسار المهني والأعمال" : "Career & Professional Growth";
  }

  // Creative / Art / Design / Writing / Music / Content
  if (/design|ui|ux|draw|paint|art|music|write|book|blog|youtube|content|video|photo|editing|podcast|film/i.test(t)) {
    return isArabic ? "الإبداع وصناعة المحتوى" : "Creative & Content Design";
  }

  // Mindset / Spiritual / Habits / Personal
  if (/pray|meditation|mind|habit|focus|discipline|routine|quran|dhikr|salah|mental/i.test(t)) {
    return isArabic ? "التركيز والنمط اليومي" : "Mindset & Daily Habits";
  }

  return isArabic ? "أهداف المسار الأساسي" : "Core Focus Objectives";
}

const PLACEHOLDER_GOAL_TITLES = new Set([
  "new goal",
  "goal",
  "untitled",
  "untitled goal",
  "general",
  "general goal",
  "general goals",
  "my goal",
  "goal title",
  "هدف",
  "هدف جديد",
  "هدف عام",
  "أهداف",
  "أهداف عامة",
  "عام",
  "عامة",
  "بدون عنوان",
  "هدفي",
  "هدفى",
]);

/** Clean stray quotes / code fences from LLM text. */
function cleanAIText(value: any): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/^[\"'`]+|[\"'`]+$/g, "")
    .replace(/```[a-z]*\n?/gi, "")
    .trim();
}

/** True when a title is empty or a meaningless placeholder. */
export function isPlaceholderGoalTitle(title?: string): boolean {
  const t = cleanAIText(title).toLowerCase().replace(/[.!؟?،,:]+$/g, "").trim();
  if (!t) return true;
  if (PLACEHOLDER_GOAL_TITLES.has(t)) return true;
  if (/^(new|untitled|general|my)\s+(goal|objective|target)$/i.test(t)) return true;
  if (/^(هدف|أهداف)\s*(جديد|جديدة|عام|عامة|أساسي)?$/.test(t)) return true;
  return false;
}

/**
 * Builds a meaningful title directly from the user's own words.
 * Used when the LLM fails or returns a placeholder, so a goal never lands
 * with an empty or generic title.
 */
export function deriveTitleFromUserMessage(message: string, isArabic = false): string {
  let t = (message || "").replace(/\s+/g, " ").trim();
  // Drop leading emojis / decorative marks
  t = t.replace(/^[\s\p{Extended_Pictographic}\uFE0F\u200D\u2600-\u27BF]+/u, "");
  // Drop common polite/filler openings
  t = t.replace(
    /^(please\s+|pls\s+)?(i\s+(really\s+)?(want|need|would\s+like|wanna|wish|plan|hope)\s+to|my\s+goal\s+is\s+to|the\s+goal\s+is\s+to|goal\s*[:\-]\s*|help\s+me\s+(to\s+)?|i'm\s+trying\s+to|i\s+am\s+trying\s+to)\s*/i,
    ""
  );
  t = t.replace(
    /^(من فضلك\s+|لو سمحت\s+)?(أريد|اريد|عايز|عاوز|نفسي|نفسى|أتمنى|اتمنى|أخطط|اطمح|هدفي هو|هدفي|الهدف هو|الهدف|ساعدني في|ساعدني على|عاوزني|عايزني)\s+/i,
    ""
  );
  // Keep the first meaningful sentence / clause
  const firstClause =
    t
      .split(/[\n.!?؟؛;]+/)
      .map((s) => s.trim())
      .find(Boolean) || t;
  t = firstClause.trim();

  if (!t) return isArabic ? "هدف جديد" : "New Goal";

  const MAX_LEN = 72;
  if (t.length > MAX_LEN) {
    const cut = t.slice(0, MAX_LEN);
    const lastSpace = cut.lastIndexOf(" ");
    t = (lastSpace > 36 ? cut.slice(0, lastSpace) : cut).trim() + "…";
  }
  if (!isArabic && /^[a-z]/.test(t)) {
    t = t[0].toUpperCase() + t.slice(1);
  }
  return t;
}

/**
 * Intelligent Conversational Goal Architect Action.
 * Transforms user natural language (voice/text) into a tailored goal, intent analysis,
 * hybrid category mapping, and up to 3 template recommendations.
 * Implements Section 1-15, 35, 36, 53-55 of Nizam_AI_Goals_Implementation_Blueprint.md.
 */
export const architectGoalIntent = action({
  args: {
    userMessage: v.string(),
    timeframe: v.string(), // "day" | "month" | "year"
    year: v.number(),
    month: v.optional(v.number()),
    day: v.optional(v.number()),
    existingSections: v.optional(v.array(v.string())),
    existingCategories: v.optional(v.array(v.string())),
    existingSubCategories: v.optional(v.array(v.string())),
    existingProjects: v.optional(v.array(v.string())),
    existingRelatedGoals: v.optional(v.array(v.string())),
    previousGoalsInSession: v.optional(
      v.array(
        v.object({
          text: v.string(),
          category: v.string(),
          templateId: v.optional(v.string()),
        })
      )
    ),
    language: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isArabic = args.language === "ar" || /[\u0600-\u06FF]/.test(args.userMessage || "");
    const fallbackTitle = deriveTitleFromUserMessage(args.userMessage, isArabic);
    const timeframe = args.timeframe || (args.day !== undefined ? "day" : args.month !== undefined ? "month" : "year");

    const timeframeContext =
      timeframe === "day"
        ? `Day ${args.day}, Month ${(args.month ?? 0) + 1}, Year ${args.year} (Daily execution scope: immediate, focused single-day outcome)`
        : timeframe === "month"
        ? `Month ${(args.month ?? 0) + 1}, Year ${args.year} (Monthly scope: 2-4 week concrete deliverables and milestones)`
        : `Full Year ${args.year} (Annual vision scope: strategic direction, macro milestones)`;

    // Consolidate known categories (strictly filtering out any generic names)
    const allCategories = Array.from(
      new Set([
        ...(args.existingCategories || []),
        ...(args.existingSections || []),
      ])
    ).filter((c) => Boolean(c && c.trim() && !isGenericCategory(c)));

    const existingSecsStr =
      allCategories.length > 0
        ? `Known User Categories in Nizam: [${allCategories.map((s) => `"${s}"`).join(", ")}]`
        : "No existing categories yet.";

    const knownProjectsStr =
      args.existingProjects && args.existingProjects.length > 0
        ? `Known Existing Projects: [${args.existingProjects.map((p) => `"${p}"`).join(", ")}]`
        : "";

    const prevGoalsStr =
      args.previousGoalsInSession && args.previousGoalsInSession.length > 0
        ? `Previous goals created in this architect session:\n${args.previousGoalsInSession
            .map((g) => `- "${g.text}" (Section: "${g.category}")`)
            .join("\n")}`
        : "";

    const systemPrompt = `You are an elite AI Goal Architect and executive productivity coach in Nizam.
Your mission is to understand the user's natural language goal intent (in Arabic or English) and convert it into a precise, beautifully structured goal blueprint.

======================================================================
SECTION A: INTENT & DIRECTION FIDELITY (ABSOLUTE CRITICAL PRIORITY)
1. USER INTENT IS THE SOLE SOURCE OF TRUTH:
   - Base the goal STRICTLY and EXCLUSIVELY on what the user stated.
   - DIRECTIONAL POLARITY IS NON-NEGOTIABLE:
     * If user wants to GAIN weight, bulk up, build muscle, or increase weight/mass:
       NEVER invert this to "weight loss", "slimming", "cutting", or a "weight loss project". The goal MUST be about weight gain / muscle building.
     * If user wants to LOSE weight, reduce fat, or cut: keep it strictly as weight loss.
     * If user states a multi-month vision (e.g. "gain 3 kg in 3 months") inside a Monthly scope:
       Recognize the 3-month ambition, and set this month's concrete deliverable (e.g. "Month 1: Gain ~1 kg & Establish Strength Routine" or "زيادة الوزن: المرحلة الأولى (+1 كجم)").
   - Never invent random hobbies, foreign languages, or unrelated financial goals when user talks about fitness or coding.

2. ACTIONABLE MILESTONES & DISCOVERY QUESTION:
   - FIRST, silently restate what the user actually wants (their subject, target numbers, deadline, constraints) before writing any field.
   - "goal.title" MUST carry their core subject and numbers in their own language (if they said "3 apps", keep "3 apps"; if they said "50 pages", keep "50 pages"). NEVER replace their specific topic with a generic theme.
   - Generate 2 to 4 high-impact, realistic milestones or actionable steps directly tailored to achieve THIS specific goal.
   - Provide a "clarifyingQuestion" with:
     * "question": exactly 1 simple, focused, friendly question SPECIFIC to this goal asking for the single most useful missing detail (deadline, current level, preferred method, available time).
     * "quickOptions": 2 to 4 short quick-reply options that make sense for THIS goal (never reuse options from another topic).

3. TIMEFRAME SCOPE:
   - ${timeframeContext}
   - Adapt outcome scope to the timeframe without altering intent.

======================================================================
SECTION B: CATEGORY INTELLIGENCE (STRICT DOMAIN CLASSIFICATION)
- STRICT PROHIBITION: NEVER output generic, lazy, or placeholder category names like "General", "General Goals", "عام", "أهداف عامة", "Miscellaneous", "Other", or "Personal".
- If any existing category in ${existingSecsStr} accurately reflects the user's specific domain, use it.
- Otherwise, generate a crisp, domain-specific category name describing the life or professional sphere:
  * For weight, gym, fitness: "Health & Physical Fitness" / "الصحة واللياقة البدنية"
  * For coding, mobile, web: "Software & App Development" / "تطوير البرمجيات والتطبيقات"
  * For learning, languages: "Learning & Skill Growth" / "التعلم وتطوير المهارات"
  * For finance, money: "Finance & Wealth Building" / "المالية والاستثمار"
- Provide "categoryRecommendation" with:
  {
    "mode": "existing" | "new",
    "name": "Category Name",
    "reason": "Why this category fits the purpose"
  }

======================================================================
SECTION C: TEMPLATE RECOMMENDATION RULES (MAX 3)
- Recommend MAXIMUM 3 template choices separating Framework from Visual Style:
  * Frameworks (Data Structure):
    - "metric" -> for goals with a numeric target (weight, distance, money, count, score).
    - "checklist" -> for standard deliverables, actionable tasks, check-off lists.
    - "roadmap" -> for courses, sequential learning, phased projects.
    - "sprint" -> for urgent, high-energy sprints, time-boxed challenges.
    - "pillar" -> for foundational habits, identity grounding, core focus.
  * Visual Styles (Appearance):
    - "dark-capsule", "glass", "paper", "book", "editorial", "minimal", "notebook"
- Recommendations MUST have:
  - Exactly 1 "primary" fit (best match).
  - Up to 2 "alternative" fits.
  - Clear rationale explaining why each layout fits the user's goal.

======================================================================
SECTION D: LANGUAGE FIDELITY & ANTI-BIAS
- Mirror the language the user wrote in (${isArabic ? "Arabic (العربية الفصحى الواضحة)" : "English"}).
- Preserve technical terms like Flutter, React, Firebase, Docker as proper nouns.
- Provide a motivating, friendly 1-2 sentence "aiResponseText" that names the user's actual subject (proving you understood it).
- CRITICAL: every example value in the JSON schema below is a STRUCTURAL PLACEHOLDER only. NEVER copy placeholder text (especially fitness/weight/gym examples) into the output. Every string must be derived ONLY from the user's message and the timeframe above.

======================================================================
Strict JSON Output Schema (all example values are placeholders — replace them):
{
  "intent": {
    "coreSubject": "The user's actual subject in 1-3 words",
    "corePurpose": "Why the user wants it",
    "goalType": "fitness | health | learning | project | habit | financial | academic | career | creative | personal | custom",
    "domain": "Short domain label for the user's topic",
    "desiredOutcome": "Concrete target outcome taken from the user's message",
    "supportingOutcomes": ["Any extra deliverables the user explicitly mentioned"]
  },
  "goal": {
    "title": "Punchy, specific outcome title in the user's language that keeps their exact subject and numbers",
    "description": "1 sentence definition of done"
  },
  "clarifyingQuestion": {
    "question": "One question specific to THIS goal that asks for the most useful missing detail",
    "quickOptions": [
      "Relevant option A for this goal",
      "Relevant option B for this goal",
      "Relevant option C for this goal"
    ]
  },
  "categoryRecommendation": {
    "mode": "existing | new",
    "name": "Domain-specific category name (never General/Other)",
    "reason": "Why this category fits the user's topic"
  },
  "templateRecommendations": [
    {
      "frameworkId": "roadmap | checklist | metric | sprint | pillar",
      "visualStyleId": "dark-capsule | glass | paper | book | editorial | minimal | notebook",
      "title": "Layout name",
      "reason": "Why this layout fits this goal",
      "fit": "primary"
    },
    {
      "frameworkId": "roadmap | checklist | metric | sprint | pillar",
      "visualStyleId": "dark-capsule | glass | paper | book | editorial | minimal | notebook",
      "title": "Alternative layout name",
      "reason": "Why this alternative also fits",
      "fit": "alternative"
    }
  ],
  "suggestedMilestones": [
    { "text": "Specific milestone 1 derived from the user's goal" },
    { "text": "Specific milestone 2 derived from the user's goal" },
    { "text": "Specific milestone 3 derived from the user's goal" }
  ],
  "suggestedProjects": [],
  "color": "#2563EB",
  "icon": "flag-outline",
  "aiResponseText": "1-2 friendly sentences naming the user's actual subject and how the goal is structured"
}`;

    const userPrompt = `User Goal Request:
"""
${args.userMessage.trim()}
"""

${existingSecsStr}
${knownProjectsStr}
${prevGoalsStr}

Architect this goal into valid JSON now.`;

    let parsed: any = {};
    let llmSucceeded = false;
    try {
      const rawJson = await callLLMForGoals(systemPrompt, userPrompt);
      parsed = JSON.parse(rawJson);
      llmSucceeded = true;
    } catch (e) {
      console.warn("architectGoalIntent fallback triggered:", e);
      parsed = {};
    }

    const fallbackDomain = deriveCategoryFromIntent(args.userMessage, isArabic);
    const isWeightGain = /gain\s+(weight|mass)|bulk|زيادة\s+الوزن|ضخام|عضل/i.test(args.userMessage);
    const isWeightLoss = /(lose|losing|loss)\s+(weight|fat)|weight\s*loss|تخسيس|نزول\s+الوزن|خسارة\s+الوزن/i.test(
      args.userMessage
    );

    // Title resolution: accept every common LLM shape, reject placeholders,
    // then derive a real title from the user's own words. Never emit "New Goal".
    const rawTitleCandidates = [
      parsed.goal?.title,
      parsed.goalTitle,
      parsed.title,
      parsed.goal?.name,
      parsed.goal_name,
      parsed.intent?.coreSubject,
    ];
    let goalTitle =
      rawTitleCandidates.map(cleanAIText).find((t) => !isPlaceholderGoalTitle(t)) || "";
    if (!goalTitle) {
      if (isWeightGain) {
        goalTitle = isArabic ? "زيادة الوزن واكتساب الكتلة العضلية" : "Gain Weight & Lean Mass";
      } else if (isWeightLoss) {
        goalTitle = isArabic ? "خسارة الوزن وتنشيف الدهون" : "Weight Loss & Conditioning";
      } else {
        goalTitle = fallbackTitle;
      }
    }

    const description =
      cleanAIText(parsed.goal?.description) ||
      cleanAIText(parsed.description) ||
      cleanAIText(parsed.goal?.details) ||
      args.userMessage.trim();

    let catRecName = cleanAIText(
      parsed.categoryRecommendation?.name ||
        parsed.categoryRecommendation?.recommendedCategory?.name ||
        parsed.suggestedHeader ||
        parsed.category ||
        ""
    );
    if (isGenericCategory(catRecName)) {
      catRecName = allCategories[0] || fallbackDomain;
    }

    const isExistingCat = parsed.categoryRecommendation?.mode === "existing" || allCategories.includes(catRecName);

    // Build header options for backward compatibility
    const headerOptions = [
      { title: catRecName, isExisting: isExistingCat },
      ...allCategories.filter((c) => c !== catRecName).map((c) => ({ title: c, isExisting: true })),
    ];

    const primaryTpl = Array.isArray(parsed.templateRecommendations) && parsed.templateRecommendations[0]
      ? parsed.templateRecommendations[0].frameworkId || parsed.templateRecommendations[0].templateId
      : parsed.suggestedTemplateId || "checklist";

    const rawQuestion = cleanAIText(parsed.clarifyingQuestion?.question);
    const rawOptions =
      parsed.clarifyingQuestion?.quickOptions ?? parsed.clarifyingQuestion?.options;
    const clarifyingQuestion = rawQuestion
      ? {
          question: rawQuestion,
          quickOptions: Array.isArray(rawOptions)
            ? rawOptions.map(cleanAIText).filter(Boolean).slice(0, 4)
            : [],
        }
      : !llmSucceeded
      ? {
          question: isArabic
            ? "ما أهم نتيجة تريد إنجازها أولاً؟"
            : "What is the single most important outcome to hit first?",
          quickOptions: isArabic
            ? ["الالتزام بالموعد النهائي", "التركيز على الجودة", "الوصول لأسرع نتيجة أولى"]
            : ["Hit the deadline", "Focus on quality", "Ship a fast first win"],
        }
      : undefined;

    const rawIntent = parsed.intent && typeof parsed.intent === "object" ? parsed.intent : {};
    const validGoalTypes = [
      "fitness",
      "health",
      "learning",
      "project",
      "habit",
      "financial",
      "academic",
      "career",
      "creative",
      "personal",
      "custom",
    ];
    const rawGoalType = cleanAIText(rawIntent.goalType).toLowerCase();
    const derivedGoalType = isWeightGain || isWeightLoss ? "fitness" : "custom";
    const intent = {
      coreSubject:
        cleanAIText(rawIntent.coreSubject) && !isPlaceholderGoalTitle(rawIntent.coreSubject)
          ? cleanAIText(rawIntent.coreSubject)
          : goalTitle,
      corePurpose: cleanAIText(rawIntent.corePurpose) || description,
      goalType: validGoalTypes.includes(rawGoalType) ? rawGoalType : derivedGoalType,
      domain: cleanAIText(rawIntent.domain) || catRecName,
      desiredOutcome: cleanAIText(rawIntent.desiredOutcome) || description,
      supportingOutcomes: Array.isArray(rawIntent.supportingOutcomes)
        ? rawIntent.supportingOutcomes.map(cleanAIText).filter(Boolean)
        : [],
    };

    const aiResponseText =
      cleanAIText(parsed.aiResponseText) ||
      (llmSucceeded
        ? isArabic
          ? `فهمت هدفك: ${goalTitle}. سأساعدك في صياغته خطوة بخطوة.`
          : `Got it — ${goalTitle}. I'll help you shape it step by step.`
        : isArabic
        ? `تعذر التحليل التلقائي الآن، فجهزت مسودة من كلماتك: ${goalTitle}. يمكنك تعديلها أو المحاولة مرة أخرى.`
        : `AI analysis was unavailable just now, so I drafted this from your words: ${goalTitle}. You can edit it or try again.`);

    const fallbackMilestones = [
      {
        text: isArabic
          ? `تحديد معايير النجاح لهدف "${goalTitle}"`
          : `Define what "done" looks like for "${goalTitle}"`,
      },
      {
        text: isArabic
          ? "تقسيم الهدف إلى خطوات أسبوعية قابلة للتنفيذ"
          : "Break the goal into weekly executable steps",
      },
      {
        text: isArabic
          ? "مراجعة التقدم وتعديل الخطة أسبوعياً"
          : "Review progress and adjust the plan weekly",
      },
    ];
    const rawMilestones = Array.isArray(parsed.suggestedMilestones)
      ? parsed.suggestedMilestones
      : Array.isArray(parsed.milestones)
      ? parsed.milestones
      : [];
    const normalizedMilestones = (rawMilestones.length > 0 ? rawMilestones : fallbackMilestones)
      .map((m: any, idx: number) => ({
        id: m?.id || `m_${Date.now()}_${idx}`,
        text: cleanAIText(typeof m === "string" ? m : m?.text || m?.title || ""),
        isCompleted: false,
      }))
      .filter((m: any) => Boolean(m.text));

    return {
      // New Architect Blueprint fields
      intent,
      goal: {
        title: goalTitle,
        description,
      },
      clarifyingQuestion,
      categoryRecommendation: {
        recommendedCategory: {
          mode: isExistingCat ? "existing" : "new",
          name: catRecName,
          reason: cleanAIText(parsed.categoryRecommendation?.reason) || "Matched to your goal topic",
        },
        alternatives: allCategories.filter((c) => c !== catRecName).map((c) => ({ name: c, reason: "Existing category" })),
        createNewCategory: !isExistingCat,
      },
      templateRecommendations: Array.isArray(parsed.templateRecommendations) && parsed.templateRecommendations.length > 0
        ? parsed.templateRecommendations.slice(0, 3)
        : [
            {
              frameworkId: primaryTpl,
              visualStyleId: "dark-capsule",
              reason: "Recommended layout for this goal",
              fit: "primary",
            },
          ],
      suggestedExpansionQuestion:
        parsed.suggestedExpansionQuestion ||
        (isArabic
          ? "هل ترغب في إضافة مهام فرعية، مشاريع، أو حفظ الهدف هكذا؟"
          : "Would you like to add milestones, projects, or keep it focused?"),
      suggestedProjects: Array.isArray(parsed.suggestedProjects) ? parsed.suggestedProjects : [],
      aiResponseText,

      // Backward compatibility fields
      goalTitle,
      description,
      suggestedHeader: catRecName,
      suggestedHeaderIsExisting: isExistingCat,
      headerOptions,
      suggestedMilestones: normalizedMilestones,
      suggestedTemplateId: primaryTpl,
      color: cleanAIText(parsed.color) || "#2563EB",
      icon: cleanAIText(parsed.icon) || "flag-outline",
    };
  },
});

/**
 * Conversational Refinement of the active goal draft.
 * Refines the goal while protecting user edits and preserving untouched fields.
 * Implements Section 30-32 of Nizam_AI_Goals_Implementation_Blueprint.md.
 */
export const refineGoalIntent = action({
  args: {
    currentDraft: v.any(), // accepts legacy or normalized draft
    instruction: v.string(),
    existingSections: v.optional(v.array(v.string())),
    language: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isArabic =
      args.language === "ar" || /[\u0600-\u06FF]/.test(args.instruction || "");
    const draft = args.currentDraft;

    const goalTitle = cleanAIText(draft.goal?.title || draft.goalTitle || draft.text || "");
    const description = cleanAIText(draft.goal?.description || draft.description || "");
    const category = cleanAIText(draft.category?.selectedName || draft.category || "");
    const frameworkId = draft.presentation?.frameworkId || draft.templateId || "roadmap";
    const visualStyleId = draft.presentation?.visualStyleId || "default";
    const milestones = draft.milestones || [];

    const systemPrompt = `You are an elite AI Goal Architect.
The user wants to tweak or refine their current goal draft via natural language instruction.

Current Draft:
- Title: "${goalTitle}"
- Description: "${description}"
- Category: "${category}"
- Framework Layout: "${frameworkId}"
- Visual Style: "${visualStyleId}"
- Milestones Count: ${milestones.length}
- Milestones: ${JSON.stringify(milestones)}

Language: ${isArabic ? "Arabic (العربية الفصحى)" : "English"}

CRITICAL REFINEMENT RULES:
1. ONLY modify what the user explicitly requested to adjust (e.g. shortening title, changing layout style, removing/adding a specific milestone).
2. DO NOT overwrite or delete untouched user data. ALWAYS keep the same core subject as the current title.
3. If the instruction is an ANSWER to a clarifying question (e.g. "3 days a week", "at home", "evenings"), do not just chat back: fold that answer into the goal's title, description, and milestones (e.g. add the frequency/home constraint into the milestones and description) while keeping the goal's subject.
4. If user requests visual style change (e.g. "make it book style" or "use paper style"), update "visualStyleId".
5. If user asks to remove an item, remove only that item.
6. Never return an empty or generic goalTitle — if unsure, keep the current title.
7. Return ONLY valid JSON matching this schema:
{
  "goalTitle": "...",
  "description": "...",
  "category": "...",
  "frameworkId": "roadmap | checklist | metric | sprint | pillar",
  "visualStyleId": "book | paper | glass | editorial | minimal | dark-capsule | notebook",
  "milestones": [
    { "id": "...", "text": "...", "isCompleted": false }
  ],
  "color": "...",
  "icon": "...",
  "aiResponseText": "${isArabic ? "رسالة توضيحية لما تم تعديله" : "Brief sentence explaining what was refined"}"
}`;

    const userPrompt = `Refinement Instruction:
"""
${args.instruction.trim()}
"""

Return the refined goal JSON now.`;

    let parsed: any = {};
    try {
      const rawJson = await callLLMForGoals(systemPrompt, userPrompt);
      parsed = JSON.parse(rawJson);
    } catch (e) {
      console.warn("refineGoalIntent error:", e);
      parsed = {};
    }

    const finalTitleCandidate = cleanAIText(parsed.goalTitle || parsed.goal?.title || parsed.title || "");
    const finalTitle =
      finalTitleCandidate && !isPlaceholderGoalTitle(finalTitleCandidate)
        ? finalTitleCandidate
        : goalTitle;
    const finalDesc =
      parsed.description !== undefined
        ? cleanAIText(parsed.description)
        : parsed.goal?.description !== undefined
        ? cleanAIText(parsed.goal.description)
        : description;
    const finalCat = cleanAIText(parsed.category) || category;
    const finalFw = parsed.frameworkId || parsed.templateId || frameworkId;
    const finalStyle = parsed.visualStyleId || visualStyleId;
    const finalMilestones = Array.isArray(parsed.milestones)
      ? parsed.milestones.map((m: any, idx: number) => ({
          id: m?.id || `m_${Date.now()}_${idx}`,
          text: cleanAIText(typeof m === "string" ? m : m?.text || ""),
          isCompleted: Boolean(m?.isCompleted),
        })).filter((m: any) => Boolean(m.text))
      : milestones;

    return {
      goalTitle: finalTitle,
      description: finalDesc,
      category: finalCat,
      templateId: finalFw,
      frameworkId: finalFw,
      visualStyleId: finalStyle,
      milestones: finalMilestones,
      color: parsed.color || draft.color || "#2563EB",
      icon: parsed.icon || draft.icon || "flag-outline",
      aiResponseText:
        cleanAIText(parsed.aiResponseText) ||
        (isArabic ? "تم تحديث الهدف وفقاً لطلبك." : "Goal updated according to your instruction."),
    };
  },
});

/**
 * Conversational Goal Expansion Action.
 * Breaks down goal into milestones, sub-goals, or project suggestions on demand.
 * Implements Section 17-21 of Nizam_AI_Goals_Implementation_Blueprint.md.
 */
export const expandGoalIntent = action({
  args: {
    goalTitle: v.string(),
    description: v.optional(v.string()),
    category: v.string(),
    timeframe: v.string(), // "day" | "month" | "year"
    userInstructions: v.string(), // e.g. "suggest milestones", "break into 4 weeks", "add Firebase"
    currentMilestones: v.optional(
      v.array(
        v.object({
          id: v.string(),
          text: v.string(),
          isCompleted: v.boolean(),
        })
      )
    ),
    language: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isArabic = args.language === "ar";
    const existingMs = args.currentMilestones || [];

    const systemPrompt = `You are an elite productivity architect in Nizam.
The user wants to expand their goal with structured milestones, sub-goals, or project candidates.

Goal Context:
- Title: "${args.goalTitle}"
- Description: "${args.description || ""}"
- Category: "${args.category}"
- Timeframe: ${args.timeframe}
- Existing Milestones: ${JSON.stringify(existingMs)}
- Language: ${isArabic ? "Arabic (العربية الفصحى)" : "English"}

RULES:
1. Base all expansion items STRICTLY on the user's instructions and the core goal outcome.
2. Provide 2 to 5 high-impact, realistic milestones or concrete sub-goals.
3. If the user mentions existing items, PRESERVE them and append/modify accordingly.
4. Detect any deliverable that qualifies as a standalone project (e.g. apps, websites, launches) and suggest them in "suggestedProjects".
5. Return valid JSON only:
{
  "milestones": [
    { "id": "m1", "text": "Specific milestone outcome", "isCompleted": false }
  ],
  "suggestedProjects": [
    { "name": "Project Name", "description": "Scope description" }
  ],
  "aiResponseText": "${isArabic ? "رسالة توضح الهيكل المقترح" : "Brief explanation of the suggested structure"}"
}`;

    const userPrompt = `User Expansion Request:
"""
${args.userInstructions.trim()}
"""

Expand this goal now in valid JSON.`;

    let parsed: any = {};
    try {
      const rawJson = await callLLMForGoals(systemPrompt, userPrompt);
      parsed = JSON.parse(rawJson);
    } catch (e) {
      console.warn("expandGoalIntent error:", e);
      parsed = {};
    }

    const milestones = Array.isArray(parsed.milestones)
      ? parsed.milestones.map((m: any, idx: number) => ({
          id: m.id || `ms_${Date.now()}_${idx}`,
          text: typeof m === "string" ? m : m.text || "",
          isCompleted: Boolean(m.isCompleted),
        }))
      : existingMs;

    const suggestedProjects = Array.isArray(parsed.suggestedProjects)
      ? parsed.suggestedProjects.map((p: any) => ({
          name: typeof p === "string" ? p : p.name || "",
          description: p.description || "",
        }))
      : [];

    return {
      milestones,
      suggestedProjects,
      aiResponseText:
        parsed.aiResponseText ||
        (isArabic ? "تم تجهيز المراحل المقترحة لهدفك." : "Structure prepared for your goal."),
    };
  },
});

/**
 * On-Demand Sub-Goals Generation (Backward Compatibility).
 */
export const generateSubGoalsAction = action({
  args: {
    goalTitle: v.string(),
    description: v.optional(v.string()),
    category: v.string(),
    timeframe: v.string(), // "day" | "month" | "year"
    userInstructions: v.string(),
    language: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const isArabic = args.language === "ar";
    const systemPrompt = `You are an elite productivity coach and goal architect.
The user wants to break down a specific goal into concrete, high-impact sub-goals / milestones.

Goal Details:
- Goal: "${args.goalTitle}"
- Description: "${args.description || ""}"
- Category: "${args.category}"
- Timeframe: ${args.timeframe}
- Language: ${isArabic ? "Arabic (العربية الفصحى)" : "English"}

CRITICAL RULES:
1. Base all sub-goals STRICTLY on the user's instructions regarding how they want this goal broken down.
2. DO NOT generate generic boilerplate or unrelated advice.
3. Make each sub-goal a clear, concrete, outcome-oriented step (between 2 to 5 items).
4. Output JSON:
{
  "milestones": [
    { "id": "m1", "text": "Specific, actionable milestone 1" }
  ],
  "aiExplanation": "Brief message"
}`;

    const userPrompt = `User Instructions for Sub-Goals:
"""
${args.userInstructions.trim()}
"""

Generate the sub-goals JSON now.`;

    const rawJson = await callLLMForGoals(systemPrompt, userPrompt);
    const parsed = JSON.parse(rawJson);

    return {
      milestones: Array.isArray(parsed.milestones)
        ? parsed.milestones.map((m: any, idx: number) => ({
            id: m.id || `ms_${Date.now()}_${idx}`,
            text: typeof m === "string" ? m : m.text || "",
            isCompleted: false,
          }))
        : [],
      aiExplanation: parsed.aiExplanation || "",
    };
  },
});

/**
 * Save Architect Goals directly to database in batch.
 * Inserts into yearlyGoals and optionally links/updates monthlyBlueprints.
 * Implements Section 48-50 of Nizam_AI_Goals_Implementation_Blueprint.md.
 */
export const saveArchitectGoals = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    year: v.number(),
    month: v.optional(v.number()),
    day: v.optional(v.number()),
    goals: v.array(
      v.object({
        text: v.string(),
        description: v.optional(v.string()),
        category: v.string(),
        categoryId: v.optional(v.id("projectCategories")),
        subCategoryId: v.optional(v.id("projectSubCategories")),
        projectId: v.optional(v.string()),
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
      })
    ),
    themeTitle: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const createdIds: string[] = [];

    for (let i = 0; i < args.goals.length; i++) {
      const g = args.goals[i];
      const sanitizedCategory = isGenericCategory(g.category)
        ? deriveCategoryFromIntent(g.text)
        : g.category;

      const id = await ctx.db.insert("yearlyGoals", {
        userId: args.userId,
        year: args.year,
        month: args.month,
        day: args.day,
        text: g.text,
        description: g.description,
        category: sanitizedCategory,
        categoryId: g.categoryId,
        subCategoryId: g.subCategoryId,
        projectId: g.projectId,
        color: g.color || "#2563EB",
        icon: g.icon || "flag-outline",
        templateId: g.templateId || "roadmap",
        visualStyleId: g.visualStyleId || "default",
        milestones: g.milestones,
        order: i,
        isCompleted: false,
        createdAt: now + i,
      });
      createdIds.push(id);
    }

    if (args.themeTitle && args.day === undefined) {
      let existingBlueprint = null;
      if (args.month !== undefined) {
        existingBlueprint = await ctx.db
          .query("monthlyBlueprints")
          .withIndex("by_user_year_month", (q) =>
            q.eq("userId", args.userId).eq("year", args.year).eq("month", args.month)
          )
          .first();
      } else {
        const allForYear = await ctx.db
          .query("monthlyBlueprints")
          .withIndex("by_user_year", (q) =>
            q.eq("userId", args.userId).eq("year", args.year)
          )
          .collect();
        existingBlueprint = allForYear.find((b) => b.month === undefined) || null;
      }

      if (existingBlueprint) {
        await ctx.db.patch(existingBlueprint._id, {
          themeTitle: args.themeTitle,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("monthlyBlueprints", {
          userId: args.userId,
          year: args.year,
          month: args.month,
          templateId: args.goals[0]?.templateId || "roadmap",
          themeTitle: args.themeTitle,
          updatedAt: now,
        });
      }
    }

    return {
      success: true,
      addedGoals: createdIds.length,
      createdIds,
    };
  },
});

/**
 * Lightweight Single-Turn Co-Pilot Action for Goal Structuring.
 * Rapidly suggests domain category, optimal framework, aesthetic icon & color,
 * and 3-4 actionable milestones for the given user intent without conversational friction.
 */
export const coPilotAssistGoal = action({
  args: {
    text: v.string(),
    timeframe: v.optional(v.string()), // "day" | "month" | "year"
    language: v.optional(v.string()),
    existingCategories: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const isArabic =
      args.language === "ar" || /[\u0600-\u06FF]/.test(args.text || "");
    const userText = args.text.trim();
    if (!userText) {
      throw new Error("Text is required for goal co-pilot assistance");
    }

    const fallbackTitle = deriveTitleFromUserMessage(userText, isArabic);

    // 1. Instant domain fallback
    const fallbackCategory = deriveCategoryFromIntent(userText, isArabic);
    let matchedCategory = fallbackCategory;
    if (args.existingCategories && args.existingCategories.length > 0) {
      const found = args.existingCategories.find(
        (c) => c.toLowerCase() === fallbackCategory.toLowerCase()
      );
      if (found) matchedCategory = found;
    }

    const buildFallbackMilestones = () => [
      {
        id: `ms_${Date.now()}_1`,
        text: isArabic
          ? `تحديد معيار الإنجاز لهدف "${fallbackTitle}"`
          : `Define the finish line for "${fallbackTitle}"`,
        isCompleted: false,
      },
      {
        id: `ms_${Date.now()}_2`,
        text: isArabic
          ? "تقسيم الهدف إلى خطوات أسبوعية قابلة للتنفيذ"
          : "Split the goal into weekly executable steps",
        isCompleted: false,
      },
      {
        id: `ms_${Date.now()}_3`,
        text: isArabic
          ? "مراجعة التقدم أسبوعياً وتعديل الخطة"
          : "Review progress weekly and adjust the plan",
        isCompleted: false,
      },
    ];

    const groqApiKey = process.env.GROQ_API_KEY;
    const geminiApiKey = process.env.GEMINI_API_KEY;

    if (!groqApiKey && !geminiApiKey) {
      return {
        category: matchedCategory,
        color: "#2563EB",
        icon: "flag-outline",
        templateId: "checklist",
        refinedTitle: fallbackTitle !== userText ? fallbackTitle : undefined,
        description: userText,
        suggestedMilestones: buildFallbackMilestones(),
      };
    }

    const systemPrompt = `You are Nizam App's goal co-pilot. Read the user's goal statement (${isArabic ? "Arabic" : "English"}) carefully and return a JSON object that proves you understood the SPECIFIC topic, numbers, and language of what they wrote.

Output JSON shape (all example values are placeholders — replace them with content from the user's text):
{
  "category": "Specific domain category for THIS topic (e.g. 'Software & App Development', 'Health & Physical Fitness', 'Learning & Skill Growth')",
  "color": "Hex color matching the category mood (#2563EB blue, #059669 green, #EA580C orange, #7C3AED purple, #D97706 amber)",
  "icon": "One Ionicons outline name matching the topic (e.g. code-slash-outline, fitness-outline, book-outline, wallet-outline, rocket-outline)",
  "templateId": "one of: 'checklist', 'roadmap', 'metric', 'sprint', 'pillar'",
  "refinedTitle": "A concise, concrete title that keeps the user's exact subject and numbers (if the user text is already concise, return it unchanged)",
  "description": "One sentence definition of done for THIS goal",
  "suggestedMilestones": [
    "Specific first step for THIS goal",
    "Specific second step for THIS goal",
    "Specific third step for THIS goal"
  ]
}
Rules:
- NEVER invent a topic the user did not mention; keep their exact subject, numbers, and language.
- Category MUST NEVER be generic (never "General", "Goals", "أهداف", "عامة").
- Provide 3 to 4 actionable, concrete milestone steps tied to the user's goal.
- Reply ONLY in valid JSON. No markdown code fences.`;

    const userPrompt = `User goal statement:\n"""\n${userText}\n"""\n\nAnalyze this exact goal and return the JSON now.`;

    try {
      const responseText = await callLLMForGoals(systemPrompt, userPrompt);
      const parsed = JSON.parse(responseText);

      const rawRefined = cleanAIText(
        parsed.refinedTitle || parsed.goalTitle || parsed.title || parsed.goal?.title || ""
      );
      const refinedTitle =
        rawRefined && !isPlaceholderGoalTitle(rawRefined)
          ? rawRefined
          : fallbackTitle !== userText
          ? fallbackTitle
          : undefined;

      const description =
        cleanAIText(parsed.description) ||
        cleanAIText(parsed.goal?.description) ||
        undefined;

      const rawMilestones = Array.isArray(parsed.suggestedMilestones)
        ? parsed.suggestedMilestones
        : Array.isArray(parsed.milestones)
        ? parsed.milestones
        : [];
      const milestones = rawMilestones
        .map((m: any, idx: number) => ({
          id: `ms_${Date.now()}_${idx}`,
          text: cleanAIText(typeof m === "string" ? m : m?.text || m?.title || ""),
          isCompleted: false,
        }))
        .filter((m: any) => Boolean(m.text));

      return {
        category:
          cleanAIText(parsed.category) && !isGenericCategory(cleanAIText(parsed.category))
            ? cleanAIText(parsed.category)
            : matchedCategory,
        color: cleanAIText(parsed.color) || "#2563EB",
        icon: cleanAIText(parsed.icon) || "flag-outline",
        templateId: ["checklist", "roadmap", "metric", "sprint", "pillar"].includes(parsed.templateId)
          ? parsed.templateId
          : "checklist",
        refinedTitle,
        description,
        suggestedMilestones: milestones.length > 0 ? milestones : buildFallbackMilestones(),
      };
    } catch (err) {
      console.warn("coPilotAssistGoal LLM call failed, returning fallback:", err);
      return {
        category: matchedCategory,
        color: "#2563EB",
        icon: "flag-outline",
        templateId: "checklist",
        refinedTitle: fallbackTitle !== userText ? fallbackTitle : undefined,
        description: userText,
        suggestedMilestones: buildFallbackMilestones(),
      };
    }
  },
});

