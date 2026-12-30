export const FOREGROUND_DEDUPE_WINDOW_MS = 120_000;
export const ACTIVE_DEVICE_PUSH_SUPPRESS_MS = 12 * 60 * 60 * 1000;
export const IMMEDIATE_ACTIVE_SUPPRESS_MS = 90_000;

export function getReminderMinuteSlot(occurrenceMs: number): number {
  return Math.floor(occurrenceMs / 60_000);
}

export function buildReminderNotificationId(taskId: string, occurrenceMs: number): string {
  return `reminder_${taskId}_${getReminderMinuteSlot(occurrenceMs)}`;
}

export function buildNotificationDedupeKey(
  kind: string | undefined,
  taskId: string | undefined,
  dueDateMs?: number,
  fallbackNowMs: number = Date.now()
): string {
  const safeKind = String(kind || 'generic');
  const safeTask = String(taskId || 'none');
  const anchorMs =
    typeof dueDateMs === 'number' && Number.isFinite(dueDateMs) && dueDateMs > 0
      ? dueDateMs
      : fallbackNowMs;
  return `${safeKind}:${safeTask}:${getReminderMinuteSlot(anchorMs)}`;
}

export function shouldSuppressDuplicateForeground(
  seenMap: Map<string, number>,
  key: string,
  nowMs: number,
  windowMs: number = FOREGROUND_DEDUPE_WINDOW_MS
): boolean {
  for (const [k, ts] of Array.from(seenMap.entries())) {
    if (nowMs - ts > windowMs) seenMap.delete(k);
  }
  const prevTs = seenMap.get(key);
  if (typeof prevTs === 'number' && nowMs - prevTs <= windowMs) {
    return true;
  }
  seenMap.set(key, nowMs);
  return false;
}

export function shouldSkipOverdueBecauseHandled(
  key: string,
  nudgedSet: Set<string>,
  scheduledDeadlineSet: Set<string>
): boolean {
  return nudgedSet.has(key) || scheduledDeadlineSet.has(key);
}

export function shouldSkipRemoteTaskStartPush(
  lastActiveAt: number | undefined,
  todoCreationTime: number | undefined,
  nowMs: number
): boolean {
  if (typeof lastActiveAt !== 'number' || !Number.isFinite(lastActiveAt)) {
    return false;
  }
  if (nowMs - lastActiveAt < IMMEDIATE_ACTIVE_SUPPRESS_MS) {
    return true;
  }
  if (
    nowMs - lastActiveAt < ACTIVE_DEVICE_PUSH_SUPPRESS_MS &&
    typeof todoCreationTime === 'number' &&
    lastActiveAt >= todoCreationTime - 60_000
  ) {
    return true;
  }
  return false;
}
