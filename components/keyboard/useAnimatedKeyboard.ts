import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { Platform } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import {
  KeyboardController,
  useGenericKeyboardHandler,
} from 'react-native-keyboard-controller';

export function useAnimatedKeyboard() {
  const initialVisible = Platform.OS !== 'web' && KeyboardController.isVisible();
  const initialHeight = initialVisible
    ? Math.max(0, KeyboardController.state().height ?? 0)
    : 0;
  const height = useSharedValue(initialHeight);
  const progress = useSharedValue(initialVisible ? 1 : 0);

  useGenericKeyboardHandler(
    {
      onSync: (e) => {
        'worklet';
        height.value = Math.max(0, e.height);
        progress.value = e.progress;
      },
      onStart: (e) => {
        'worklet';
        if (e.duration === 0) {
          height.value = Math.max(0, e.height);
          progress.value = e.progress;
        }
      },
      onMove: (e) => {
        'worklet';
        height.value = Math.max(0, e.height);
        progress.value = e.progress;
      },
      onInteractive: (e) => {
        'worklet';
        height.value = Math.max(0, e.height);
        progress.value = e.progress;
      },
      onEnd: (e) => {
        'worklet';
        height.value = Math.max(0, e.height);
        progress.value = e.progress;
      },
    },
    []
  );

  return { height, progress };
}

type FocusableInput = {
  focus?: () => void;
  isFocused?: () => boolean;
};

export function useModalAutoFocus(
  inputRef: RefObject<FocusableInput | null>,
  visible: boolean,
  enabled = true
) {
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleRef = useRef(visible);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  const clearScheduled = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const focusOnce = useCallback(() => {
    if (!enabled || !visibleRef.current) return;
    clearScheduled();
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (!visibleRef.current) return;
      if (Platform.OS === 'android') {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          if (visibleRef.current && !inputRef.current?.isFocused?.()) {
            inputRef.current?.focus?.();
          }
        }, 40);
      } else if (!inputRef.current?.isFocused?.()) {
        inputRef.current?.focus?.();
      }
    });
  }, [clearScheduled, enabled, inputRef]);

  useEffect(() => {
    if (!visible) {
      clearScheduled();
      return;
    }
    if (Platform.OS === 'web' && enabled) {
      focusOnce();
    }
    return clearScheduled;
  }, [clearScheduled, enabled, focusOnce, visible]);

  return focusOnce;
}
