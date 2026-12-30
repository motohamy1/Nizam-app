export type CardStackSwipeDirection = 1 | -1;

export function syncStackKeys(prevOrder: string[], canonicalKeys: string[]): string[] {
  const validSet = new Set(canonicalKeys);
  const next = prevOrder.filter((k) => validSet.has(k));
  for (const k of canonicalKeys) {
    if (!next.includes(k)) next.push(k);
  }
  return next;
}

export function cycleStackOrderKeys(
  prevOrder: string[],
  canonicalKeys: string[],
  direction: CardStackSwipeDirection
): string[] {
  const next = syncStackKeys(prevOrder, canonicalKeys);
  if (next.length < 2) return next;
  if (direction === -1) {
    return [next[next.length - 1], ...next.slice(0, -1)];
  }
  return [...next.slice(1), next[0]];
}

export function resolveCardSwipeDirection(
  translationX: number,
  velocityX: number,
  isRTL: boolean
): CardStackSwipeDirection {
  'worklet';
  const signal = Math.abs(translationX) >= 12 ? translationX : velocityX;
  const movedRight = signal >= 0;
  const isForward = isRTL ? movedRight : !movedRight;
  return isForward ? 1 : -1;
}
