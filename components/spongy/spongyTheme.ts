import { Platform } from 'react-native';

export type BucketKey = 'planned_focus' | 'reactive_work' | 'rest' | 'drift';
export type ActorKey = 'spongy' | 'goals' | 'spaces' | 'streak' | 'user';

export interface SpongyPalette {
  ground: string;
  surface: string;
  surfaceHigh: string;
  ink: string;
  inkMuted: string;
  border: string;
  accent: string;
  onAccent: string;
  lavender: string;
  onLavender: string;
  lime: string;
  onLime: string;
  cream: string;
  onCream: string;
  mint: string;
  onMint: string;
  rose: string;
  onRose: string;
  roseBorder: string;
  roseTint: string;
  accentTint: string;
}

const DARK_PALETTE: SpongyPalette = {
  ground: '#0E0F14',
  surface: '#181922',
  surfaceHigh: '#222432',
  ink: '#FFFFFF',
  inkMuted: '#8E92A0',
  border: '#282A38',
  accent: '#3B82F6',
  onAccent: '#FFFFFF',
  lavender: '#DBD4FD',
  onLavender: '#23173D',
  lime: '#E5F19D',
  onLime: '#16270E',
  cream: '#F6E5C9',
  onCream: '#2D1E0C',
  mint: '#DEFEF9',
  onMint: '#0A2B3A',
  rose: '#FB7185',
  onRose: '#2D050D',
  roseBorder: 'rgba(251, 113, 133, 0.42)',
  roseTint: 'rgba(251, 113, 133, 0.14)',
  accentTint: 'rgba(59, 130, 246, 0.22)',
};

const LIGHT_PALETTE: SpongyPalette = {
  ground: '#F3F3FC',
  surface: '#FFFFFF',
  surfaceHigh: '#ECECF9',
  ink: '#1E1B35',
  inkMuted: '#60627E',
  border: '#DDDCEF',
  accent: '#2563EB',
  onAccent: '#FFFFFF',
  lavender: '#6C38E9',
  onLavender: '#FFFFFF',
  lime: '#A4E200',
  onLime: '#16270E',
  cream: '#FFB986',
  onCream: '#2D1E0C',
  mint: '#00E8DE',
  onMint: '#04463F',
  rose: '#BB2441',
  onRose: '#FFFFFF',
  roseBorder: 'rgba(187, 36, 65, 0.38)',
  roseTint: 'rgba(187, 36, 65, 0.10)',
  accentTint: 'rgba(37, 99, 235, 0.16)',
};

export function getSpongyPalette(isDarkMode: boolean): SpongyPalette {
  return isDarkMode ? DARK_PALETTE : LIGHT_PALETTE;
}

export const MONO_FONT = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

export const BUCKET_META: Record<
  BucketKey,
  { pastel: string; labelEn: string; labelAr: string; icon: string }
> = {
  planned_focus: {
    pastel: '#e5f19d',
    labelEn: 'Focus',
    labelAr: 'تركيز',
    icon: 'flash-outline',
  },
  reactive_work: {
    pastel: '#f6e5c9',
    labelEn: 'Life / Other',
    labelAr: 'أنشطة أخرى',
    icon: 'walk-outline',
  },
  rest: {
    pastel: '#defef9',
    labelEn: 'Rest / Sleep',
    labelAr: 'راحة / نوم',
    icon: 'bed-outline',
  },
  drift: {
    pastel: '#FB7185',
    labelEn: 'Drift',
    labelAr: 'تشتت',
    icon: 'hourglass-outline',
  },
};

export function bucketColor(bucket: string, isDarkMode: boolean): string {
  const p = getSpongyPalette(isDarkMode);
  switch (bucket) {
    case 'planned_focus':
      return p.lime;
    case 'reactive_work':
      return p.cream;
    case 'rest':
      return p.mint;
    case 'drift':
      return p.rose;
    default:
      return p.lime;
  }
}

export function bucketInkColor(bucket: string, isDarkMode: boolean): string {
  const p = getSpongyPalette(isDarkMode);
  switch (bucket) {
    case 'planned_focus':
      return p.onLime;
    case 'reactive_work':
      return p.onCream;
    case 'rest':
      return p.onMint;
    case 'drift':
      return p.onRose;
    default:
      return p.onLime;
  }
}

export function actorColor(
  actor: string | undefined,
  isDarkMode: boolean
): { bg: string; fg: string; labelEn: string; labelAr: string } {
  const p = getSpongyPalette(isDarkMode);
  switch (actor) {
    case 'goals':
      return { bg: p.rose, fg: p.onRose, labelEn: 'GOALS', labelAr: 'أهداف' };
    case 'spaces':
      return { bg: p.lavender, fg: p.onLavender, labelEn: 'SPACES', labelAr: 'مساحات' };
    case 'streak':
      return { bg: p.lime, fg: p.onLime, labelEn: 'STREAK', labelAr: 'استمرار' };
    case 'user':
      return { bg: p.mint, fg: p.onMint, labelEn: 'YOU', labelAr: 'أنت' };
    case 'spongy':
    default:
      return { bg: p.accent, fg: p.onAccent, labelEn: 'SPONGY', labelAr: 'سبونجي' };
  }
}

export function formatDurationCompact(ms: number, isArabic: boolean): string {
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins < 60) return isArabic ? `${mins} د` : `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) return isArabic ? `${h} س` : `${h}h`;
  return isArabic ? `${h}س ${m}د` : `${h}h ${m}m`;
}

export function formatClockHHMMSS(ms: number): string {
  const totalSecs = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const s = totalSecs % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function format24hTime(ts: number | undefined): string {
  if (!ts) return '--:--';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatMinutes24h(mins: number | undefined): string {
  const total = typeof mins === 'number' ? mins : 8 * 60 + 30;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = Math.floor(wrapped % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatClockTime(ts: number | undefined, isArabic: boolean): string {
  if (!ts) return '';
  const d = new Date(ts);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h >= 12 ? (isArabic ? 'م' : 'PM') : isArabic ? 'ص' : 'AM';
  return `${h12}:${m} ${suffix}`;
}

export function formatMinutesLabel(mins: number | undefined, isArabic: boolean): string {
  const total = typeof mins === 'number' ? mins : 8 * 60;
  const h = Math.floor((((total % 1440) + 1440) % 1440) / 60);
  const m = String(total % 60).padStart(2, '0');
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h >= 12 ? (isArabic ? 'م' : 'PM') : isArabic ? 'ص' : 'AM';
  return `${h12}:${m} ${suffix}`;
}
