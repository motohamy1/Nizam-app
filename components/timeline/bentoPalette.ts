import { fillColor, isLightColor, textOn } from '@/utils/colorUtils';

export interface BentoSwatch {
  key: string;
  fill: string;
  ink: string;
  inkSoft: string;
  isLight: boolean;
  doneCheckBg: string;
  doneCheckIcon: string;
  doneBarFill: string;
  doneText: string;
  doneCueBg: string;
  timeUpBarFill: string;
  timeUpText: string;
  timeUpRing: string;
  timeUpTint: string;
  timeUpCueBg: string;
  progressTrack: string;
  progressFill: string;
  pausedFill: string;
  noTimeRail: string;
}

/**
 * Eight of the ten slots come from the app's brand colors (the primary purple, its
 * lighter tint, and the lavender / lime / cream / mint quartet). The last two
 * (rose, sky) are the deliberate outsiders that keep the board varied.
 * Pastels pass through fillColor, so light mode gets its vivid versions.
 */
const SLOTS = [
  '#8b53fe',
  '#dbd4fd',
  '#e5f19d',
  '#f6e5c9',
  '#B79BFF',
  '#defef9',
  '#f9a8d4',
  '#8b53fe',
  '#e5f19d',
  '#8ECBFF',
];

const hashString = (value: string) => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

const toSwatch = (slot: string, isDarkMode: boolean): BentoSwatch => {
  const fill = fillColor(slot, isDarkMode);
  const ink = textOn(fill, '#1E1B35', '#FFFFFF');
  const isLight = isLightColor(fill);
  return {
    key: slot,
    fill,
    ink,
    inkSoft: ink + 'B3',
    isLight,
    doneCheckBg: isLight ? '#15803D' : '#22C55E',
    doneCheckIcon: isLight ? '#FFFFFF' : '#052E16',
    doneBarFill: isLight ? '#14532D' : '#86EFAC',
    doneText: '#052E16',
    doneCueBg: isLight ? 'transparent' : '#DCFCE7',
    timeUpBarFill: isLight ? '#9F1239' : '#FECDD3',
    timeUpText: isLight ? '#4C0519' : '#881337',
    timeUpRing: isLight ? '#9F1239' : '#FECDD3',
    timeUpTint: isLight ? 'rgba(159, 18, 57, 0.14)' : 'rgba(254, 205, 211, 0.22)',
    timeUpCueBg: isLight ? 'rgba(159, 18, 57, 0.14)' : '#FFE4E6',
    progressTrack: ink + '20',
    progressFill: ink,
    pausedFill: ink + '85',
    noTimeRail: ink + '45',
  };
};

/** Stable colour per id, skipping any colour used by the nearest neighbours. */
export function pickSwatch(id: string, isDarkMode: boolean, avoid: string[] = []): BentoSwatch & { slot: number } {
  const start = hashString(id) % SLOTS.length;
  for (let step = 0; step < SLOTS.length; step++) {
    const slot = (start + step) % SLOTS.length;
    if (!avoid.includes(SLOTS[slot]) || step === SLOTS.length - 1) {
      return { ...toSwatch(SLOTS[slot], isDarkMode), key: SLOTS[slot], slot };
    }
  }
  return { ...toSwatch(SLOTS[start], isDarkMode), key: SLOTS[start], slot: start };
}

/**
 * Fixed signature colour per schedule kind so every kind has its own look on
 * the timeline: Task = lime, Meeting = sky, Appointment = cream,
 * Checklist = mint, Bullet note = lavender. Unknown kinds fall back to the
 * id-hashed palette so other cards stay varied.
 */
const KIND_SLOTS: Record<string, string> = {
  task: '#e5f19d',
  meeting: '#8ECBFF',
  appointment: '#f6e5c9',
  checklist: '#defef9',
  bullet: '#B79BFF',
  prayer: '#8b53fe',
  planned_focus: '#e5f19d',
  reactive_work: '#f6e5c9',
  rest: '#defef9',
  drift: '#f9a8d4',
};

export function pickKindSwatch(
  kind: string | undefined,
  id: string,
  isDarkMode: boolean,
  avoid: string[] = []
): BentoSwatch & { slot: number } {
  const slot = kind ? KIND_SLOTS[kind] : undefined;
  if (slot) {
    return { ...toSwatch(slot, isDarkMode), key: slot, slot: Math.max(0, SLOTS.indexOf(slot)) };
  }
  return pickSwatch(id, isDarkMode, avoid);
}
