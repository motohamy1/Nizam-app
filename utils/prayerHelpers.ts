export type PrayerKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha' | 'general';

const PRAYER_PATTERNS: Array<{ key: Exclude<PrayerKey, 'general'>; re: RegExp }> = [
  { key: 'fajr', re: /\b(fajr|dawn\s+prayer|subh)\b|الفجر|فجر|الصبح/i },
  { key: 'dhuhr', re: /\b(dhuhr|zuhr|dhuhur|thuhr|duhr|noon\s+prayer|jumuah|jummah|friday\s+prayer)\b|الظهر|ظهر|الجمعة|جمعة/i },
  { key: 'asr', re: /\b(asr|afternoon\s+prayer)\b|العصر|عصر/i },
  { key: 'maghrib', re: /\b(maghrib|magrib|sunset\s+prayer)\b|المغرب|مغرب/i },
  { key: 'isha', re: /\b(isha|ishaa|night\s+prayer|taraweeh|witr|tahajjud)\b|العشاء|عشاء|التراويح|الوتر|القيام/i },
];

const GENERAL_PRAYER_RE = /\b(prayer|prayers|pray|prayed|salah|salat|namaz|duha)\b|صلاة|صلاه|صليت|صلّيت|أصلي|اصلي|الضحى/i;

export function getPrayerKeyFromTitle(title?: string | null): PrayerKey | null {
  const t = String(title || '').trim();
  if (!t) return null;
  for (const { key, re } of PRAYER_PATTERNS) {
    if (re.test(t)) return key;
  }
  if (GENERAL_PRAYER_RE.test(t)) return 'general';
  return null;
}

export function isPrayerTitle(title?: string | null): boolean {
  return getPrayerKeyFromTitle(title) !== null;
}

export function getPrayerEmoji(keyOrTitle?: string | null): string {
  const raw = String(keyOrTitle || '').trim().toLowerCase();
  const key =
    raw === 'fajr' || raw === 'dhuhr' || raw === 'asr' || raw === 'maghrib' || raw === 'isha'
      ? raw
      : getPrayerKeyFromTitle(keyOrTitle);
  switch (key) {
    case 'fajr':
      return '🌅';
    case 'dhuhr':
      return '☀️';
    case 'asr':
      return '🌤️';
    case 'maghrib':
      return '🌇';
    case 'isha':
      return '🌙';
    default:
      return '🕌';
  }
}
