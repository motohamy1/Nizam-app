/**
 * Drop-in replacement for React Native's `Alert` that renders alerts with the
 * app's own theme instead of the unthemed native dialog.
 *
 * Usage stays identical to the native API:
 *   Alert.alert(title, message, buttons?, options?)
 *
 * Calls are dispatched to the single <AppAlertHost /> mounted at the app root
 * (see app/_layout.tsx). If the host is not mounted the alert is dropped and a
 * development warning is logged.
 */

export type AppAlertButtonStyle = "default" | "cancel" | "destructive";

export interface AppAlertButton {
  text?: string;
  onPress?: (...args: any[]) => any;
  style?: AppAlertButtonStyle;
}

export interface AppAlertOptions {
  /** Whether tapping the backdrop / pressing Back dismisses the alert. */
  cancelable?: boolean;
  /** Called when the alert is dismissed without pressing a button. */
  onDismiss?: () => void;
}

export interface AppAlertRequest {
  id: number;
  title: string;
  message?: string;
  buttons: AppAlertButton[];
  options?: AppAlertOptions;
}

type AppAlertHandler = (request: AppAlertRequest) => void;

const handlers = new Set<AppAlertHandler>();
const pending: AppAlertRequest[] = [];
let nextAlertId = 1;

export function subscribeToAppAlerts(handler: AppAlertHandler): () => void {
  handlers.add(handler);
  // Flush alerts raised before the host mounted (e.g. during app bootstrap).
  while (pending.length > 0) {
    const request = pending.shift();
    if (request) handler(request);
  }
  return () => {
    handlers.delete(handler);
  };
}

function dispatch(request: AppAlertRequest) {
  const handler = handlers.values().next().value as AppAlertHandler | undefined;
  if (handler) {
    handler(request);
    return;
  }
  pending.push(request);
}

export const Alert = {
  alert(
    title: string,
    message?: string,
    buttons?: AppAlertButton[],
    options?: AppAlertOptions
  ): void {
    const normalizedButtons =
      buttons && buttons.length > 0
        ? buttons
        : [{ text: "OK", style: "default" as AppAlertButtonStyle }];

    dispatch({
      id: nextAlertId++,
      title: title ?? "",
      message,
      buttons: normalizedButtons,
      options,
    });
  },
};
