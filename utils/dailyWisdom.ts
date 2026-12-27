export type WisdomCadence = '8h' | '12h' | '24h' | '72h' | 'manual';
export type WisdomOrder = 'sequential' | 'shuffled';

export interface WisdomEntry {
  id: string;
  en: string;
  ar: string;
}

export interface WisdomPreferences {
  cadence: WisdomCadence;
  order: WisdomOrder;
  customAnchorEn: string;
  customAnchorAr: string;
  pinnedQuoteId: string | null;
  manualOffset: number;
  shuffleSeed: number;
}

export const WISDOM_PREFS_STORAGE_KEY = 'nizam_home_wisdom_prefs_v1';
export const DEFAULT_ANCHOR_EN = '';
export const DEFAULT_ANCHOR_AR = '';

export const DEFAULT_WISDOM_PREFS: WisdomPreferences = {
  cadence: '24h',
  order: 'sequential',
  customAnchorEn: '',
  customAnchorAr: '',
  pinnedQuoteId: null,
  manualOffset: 0,
  shuffleSeed: 1,
};

export const CADENCE_INTERVAL_MS: Record<Exclude<WisdomCadence, 'manual'>, number> = {
  '8h': 8 * 3600000,
  '12h': 12 * 3600000,
  '24h': 24 * 3600000,
  '72h': 72 * 3600000,
};

const VALID_CADENCES = new Set<WisdomCadence>(['8h', '12h', '24h', '72h', 'manual']);
const VALID_ORDERS = new Set<WisdomOrder>(['sequential', 'shuffled']);

const EN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const EN_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const AR_DAYS = [
  'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت',
] as const;
const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
] as const;

export const WISDOM_POOL: readonly WisdomEntry[] = [
  { id: 'w01', en: 'Small honest progress beats an ambitious plan left untouched.', ar: 'خطوة صغيرة حقيقية خير من خطة كبيرة بلا تنفيذ.' },
  { id: 'w02', en: 'Protect your first focused hour before the day gets noisy.', ar: 'احمِ أول ساعة تركيز قبل أن يبدأ ضجيج اليوم.' },
  { id: 'w03', en: 'Clarity arrives faster through action than endless thinking.', ar: 'الوضوح يأتي بالفعل أسرع من كثرة التفكير.' },
  { id: 'w04', en: 'Finish one thing well before opening three more.', ar: 'أتقن مهمة واحدة قبل أن تفتح ثلاث مهام أخرى.' },
  { id: 'w05', en: 'Your calm attention is more valuable than frantic speed.', ar: 'انتباهك الهادئ أثمن بكثير من السرعة المرتبكة.' },
  { id: 'w06', en: 'A written next step turns worry into simple movement.', ar: 'تحديد الخطوة القادمة يحوّل القلق إلى حركة بسيطة.' },
  { id: 'w07', en: 'Consistency on quiet days builds strength for hard ones.', ar: 'الاستمرار في الأيام الهادئة يصنع قوة للأيام الصعبة.' },
  { id: 'w08', en: 'Say no politely so your yes still carries real weight.', ar: 'تعلّم أن تقول لا بلطف ليبقى لنعم معنى حقيقي.' },
  { id: 'w09', en: 'Rest is part of the rhythm, not a reward for burning out.', ar: 'الراحة جزء من الإيقاع وليست جائزة بعد الإنهاك.' },
  { id: 'w10', en: 'Start badly if needed; momentum edits better than doubt.', ar: 'ابدأ ولو ببساطة؛ الاستمرار يصلح أكثر من التردد.' },
  { id: 'w11', en: 'Give important work a real time block, not leftover minutes.', ar: 'امنح العمل المهم وقتاً واضحاً لا بقايا دقائق.' },
  { id: 'w12', en: 'Cut the noise around your desk to quiet the noise inside.', ar: 'خفف الفوضى حولك ليهدأ التشتت في ذهنك.' },
  { id: 'w13', en: 'Measure the day by what mattered, not how busy it felt.', ar: 'قِس يومك بما أحدث فرقاً لا بمقدار انشغالك.' },
  { id: 'w14', en: 'One pause to breathe can rescue an entire afternoon.', ar: 'وقفة هادئة للتنفس قد تنقذ بقية يومك كله.' },
  { id: 'w15', en: 'Discipline is kindness toward your future self.', ar: 'الانضباط صورة صادقة من اللطف مع نفسك في الغد.' },
  { id: 'w16', en: 'Shrink the task until starting feels nearly effortless.', ar: 'صغّر المهمة حتى يصبح البدء فيها سهلاً وخفيفاً.' },
  { id: 'w17', en: 'Not every urgent message deserves your immediate focus.', ar: 'ليست كل رسالة عاجلة تستحق تركيزك فوراً.' },
  { id: 'w18', en: 'Keep promises to yourself as seriously as ones to others.', ar: 'التزم بوعودك لنفسك كما تلتزم بها مع الآخرين.' },
  { id: 'w19', en: 'Energy follows direction; choose where this hour goes.', ar: 'طاقتك تتبع وجهتك؛ اختر أين تضع هذه الساعة.' },
  { id: 'w20', en: 'Review gently, adjust clearly, and begin again tomorrow.', ar: 'راجع بهدوء، وعدّل بوضوح، وابدأ من جديد غداً.' },
  { id: 'w21', en: 'Deep work grows when notifications stay silent.', ar: 'العمل العميق يزدهر حين تصمت الإشعارات.' },
  { id: 'w22', en: 'Good systems carry you on days motivation stays away.', ar: 'النظام الجيد يحملك في الأيام التي يغيب فيها الحماس.' },
  { id: 'w23', en: 'Choose progress over perfection and keep moving forward.', ar: 'اختر التقدم على الكمال وواصل الطريق بثبات.' },
  { id: 'w24', en: 'A shorter list done completely beats a long list half done.', ar: 'قائمة قصيرة مكتملة أفضل من قائمة طويلة ناقصة.' },
  { id: 'w25', en: 'Ask what makes today lighter, then do that first.', ar: 'اسأل نفسك ما الذي يخفف يومك وابدأ به أولاً.' },
  { id: 'w26', en: 'Notice small wins before rushing toward the next mountain.', ar: 'انتبه لإنجازاتك الصغيرة قبل الركض نحو الهدف التالي.' },
  { id: 'w27', en: 'Every distraction quietly taxes the work you care about.', ar: 'كل تشتيت يأخذ بهدوء من جودة العمل الذي يهمك.' },
  { id: 'w28', en: 'Steady effort compounds long before results look dramatic.', ar: 'الجهد المستمر يتراكم طويلاً قبل أن تظهر نتائجه.' },
  { id: 'w29', en: 'Shape your mornings around creation, not reaction.', ar: 'اجعل صباحك للبناء والتركيز لا لردود الأفعال.' },
  { id: 'w30', en: 'Close open loops so your mind can finally exhale.', ar: 'أغلق المهام المعلّقة ليهدأ ذهنك أخيراً.' },
  { id: 'w31', en: 'When stuck, write the exact question you need to answer.', ar: 'حين تتوقف، اكتب السؤال الدقيق الذي تريد حله.' },
  { id: 'w32', en: 'Speed helps only when you are facing the right direction.', ar: 'السرعة لا تنفع إلا حين تكون في الاتجاه الصحيح.' },
  { id: 'w33', en: 'Leave your workspace ready for tomorrow’s easy start.', ar: 'اترك مكان عملك جاهزاً لبداية سهلة غداً.' },
  { id: 'w34', en: 'Patience with the process saves time spent starting over.', ar: 'الصبر على الطريق يوفر وقت البدء من جديد.' },
  { id: 'w35', en: 'Focus on what stays inside your control right now.', ar: 'ركّز على ما يقع تحت سيطرتك في هذه اللحظة.' },
  { id: 'w36', en: 'Treat attention like a budget and spend it intentionally.', ar: 'عامل انتباهك كميزانية وأنفقه بوعي واختيار.' },
  { id: 'w37', en: 'One focused sprint can unlock a week of hesitation.', ar: 'جلسة تركيز واحدة قد تكسر أسبوعاً من التردد.' },
  { id: 'w38', en: 'Keep your goals visible and your next action obvious.', ar: 'اجعل هدفك واضحاً وخطوتك التالية ظاهرة.' },
  { id: 'w39', en: 'Done with care today builds trust for bigger days ahead.', ar: 'إتقان اليوم يصنع ثقة لأيام وأهداف أكبر.' },
  { id: 'w40', en: 'Simplify the routine before trying to push harder.', ar: 'بسّط روتينك أولاً قبل أن تطلب من نفسك جهداً أكبر.' },
  { id: 'w41', en: 'Delayed tasks weigh heavier than the work itself.', ar: 'تأجيل المهام يثقل النفس أكثر من أدائها.' },
  { id: 'w42', en: 'Learn something useful from each pause and keep walking.', ar: 'خذ فائدة من كل تعثر ثم أكمل طريقك بهدوء.' },
  { id: 'w43', en: 'Respect your peak energy hours like key appointments.', ar: 'احترم ساعات نشاطك القصوى كما تحترم أهم مواعيدك.' },
  { id: 'w44', en: 'A calm pace keeps both your mind and quality intact.', ar: 'الوتيرة الهادئة تحفظ صفاء ذهنك وجودة عملك.' },
  { id: 'w45', en: 'Turn vague wishes into dates, times, and first actions.', ar: 'حوّل الأمنيات العامة إلى موعد ووقت وخطوة أولى.' },
  { id: 'w46', en: 'Gratitude keeps ambition grounded while you build.', ar: 'الامتنان يبقي طموحك متوازناً أثناء البناء.' },
  { id: 'w47', en: 'Reset quickly when a plan slips; the day is still open.', ar: 'استعد توازنك سريعاً إذا تعثرت الخطة فاليوم ما زال مفتوحاً.' },
  { id: 'w48', en: 'Show up with honest effort and let daily habits lead.', ar: 'احضر بجهد صادق ودع العادات اليومية تقود النتيجة.' },
];

export function sanitizeWisdomPrefs(raw: unknown): WisdomPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_WISDOM_PREFS };
  }
  const src = raw as Record<string, unknown>;
  const cadence = VALID_CADENCES.has(src.cadence as WisdomCadence)
    ? (src.cadence as WisdomCadence)
    : DEFAULT_WISDOM_PREFS.cadence;
  const order = VALID_ORDERS.has(src.order as WisdomOrder)
    ? (src.order as WisdomOrder)
    : DEFAULT_WISDOM_PREFS.order;
  const customAnchorEn =
    typeof src.customAnchorEn === 'string' ? src.customAnchorEn.slice(0, 42) : '';
  const customAnchorAr =
    typeof src.customAnchorAr === 'string' ? src.customAnchorAr.slice(0, 42) : '';
  const pinnedQuoteId =
    typeof src.pinnedQuoteId === 'string' &&
    WISDOM_POOL.some((entry) => entry.id === src.pinnedQuoteId)
      ? src.pinnedQuoteId
      : null;
  const manualOffset =
    typeof src.manualOffset === 'number' && Number.isFinite(src.manualOffset)
      ? Math.trunc(src.manualOffset)
      : 0;
  const shuffleSeed =
    typeof src.shuffleSeed === 'number' && Number.isFinite(src.shuffleSeed)
      ? Math.max(1, Math.trunc(src.shuffleSeed))
      : 1;

  return {
    cadence,
    order,
    customAnchorEn,
    customAnchorAr,
    pinnedQuoteId,
    manualOffset,
    shuffleSeed,
  };
}

export function buildShuffledIndices(length: number, seed: number): number[] {
  const result = Array.from({ length }, (_, idx) => idx);
  let state = (Math.trunc(seed) ^ 0x6d2b79f5) >>> 0;
  const nextRand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

export function resolveActiveWisdom(
  prefs: WisdomPreferences,
  nowMs: number = Date.now()
): { entry: WisdomEntry; index: number; isPinned: boolean } {
  if (prefs.pinnedQuoteId) {
    const pinnedIdx = WISDOM_POOL.findIndex((item) => item.id === prefs.pinnedQuoteId);
    if (pinnedIdx >= 0) {
      return {
        entry: WISDOM_POOL[pinnedIdx],
        index: pinnedIdx,
        isPinned: true,
      };
    }
  }

  const len = WISDOM_POOL.length;
  const localMs = nowMs - new Date(nowMs).getTimezoneOffset() * 60000;
  const bucket =
    prefs.cadence === 'manual'
      ? 0
      : Math.floor(localMs / CADENCE_INTERVAL_MS[prefs.cadence]);
  const totalStep = bucket + prefs.manualOffset;
  const slot = ((totalStep % len) + len) % len;
  const cycle = Math.floor(totalStep / len);
  const poolIndex =
    prefs.order === 'shuffled'
      ? buildShuffledIndices(len, prefs.shuffleSeed + cycle * 9973)[slot]
      : slot;

  return {
    entry: WISDOM_POOL[poolIndex],
    index: poolIndex,
    isPinned: false,
  };
}

export function getMsUntilNextRotation(
  cadence: WisdomCadence,
  nowMs: number = Date.now()
): number | null {
  if (cadence === 'manual') return null;
  const interval = CADENCE_INTERVAL_MS[cadence];
  const localMs = nowMs - new Date(nowMs).getTimezoneOffset() * 60000;
  const remainder = ((localMs % interval) + interval) % interval;
  return Math.max(1000, interval - remainder);
}

export function getCadenceShortLabel(
  cadence: WisdomCadence,
  isPinned: boolean,
  isArabic: boolean
): string {
  if (isPinned) return isArabic ? 'مثبّتة' : 'Pinned';
  switch (cadence) {
    case '8h':
      return isArabic ? '8 س' : '8h';
    case '12h':
      return isArabic ? '12 س' : '12h';
    case '24h':
      return isArabic ? 'يومياً' : 'Daily';
    case '72h':
      return isArabic ? '3 أيام' : '3d';
    case 'manual':
      return isArabic ? 'يدوي' : 'Manual';
  }
}

export function formatCompactHeaderDate(timestampMs: number, isArabic: boolean): string {
  const date = new Date(timestampMs);
  const dayName = isArabic ? AR_DAYS[date.getDay()] : EN_DAYS[date.getDay()];
  const monthName = isArabic ? AR_MONTHS[date.getMonth()] : EN_MONTHS[date.getMonth()];
  const dayNum = date.getDate();
  return isArabic
    ? `${dayName}، ${dayNum} ${monthName}`
    : `${dayName}, ${dayNum} ${monthName}`;
}
