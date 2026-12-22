import { fillColor, textOn } from '@/utils/colorUtils';

export interface BentoSwatch {
  key: string;
  fill: string;
  ink: string;
  inkSoft: string;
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
  return { key: slot, fill, ink, inkSoft: ink + 'B3' };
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
