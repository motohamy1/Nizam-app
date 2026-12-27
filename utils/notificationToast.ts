export type ToastTone = 'info' | 'success' | 'warning' | 'timer';

export interface NotificationToastItem {
  id: string;
  title: string;
  body?: string;
  tone: ToastTone;
  taskId?: string;
  route?: string;
  durationMs?: number;
}

type ToastListener = (toast: NotificationToastItem | null) => void;

const listeners = new Set<ToastListener>();
let lastToastKey = '';
let lastToastAt = 0;

export function subscribeNotificationToast(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function showNotificationToast(toast: Omit<NotificationToastItem, 'id'>): void {
  const now = Date.now();
  const dedupeKey = `${toast.tone}:${toast.title}:${toast.body || ''}:${toast.taskId || ''}`;
  if (dedupeKey === lastToastKey && now - lastToastAt < 1800) {
    return;
  }
  lastToastKey = dedupeKey;
  lastToastAt = now;

  const item: NotificationToastItem = {
    ...toast,
    id: `${now}_${Math.random().toString(36).slice(2, 7)}`,
    durationMs: toast.durationMs ?? 3600,
  };
  for (const listener of listeners) {
    try {
      listener(item);
    } catch {}
  }
}

export function dismissNotificationToast(): void {
  for (const listener of listeners) {
    try {
      listener(null);
    } catch {}
  }
}
