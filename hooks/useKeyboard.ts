import { useCallback } from 'react';
import { Keyboard, Platform } from 'react-native';
import {
  KeyboardController,
  useKeyboardState,
} from 'react-native-keyboard-controller';

export interface KeyboardState {
  keyboardHeight: number;
  isKeyboardVisible: boolean;
  dismiss: () => void;
}

function useKeyboardNative(): KeyboardState {
  const isKeyboardVisible = useKeyboardState((state) => state.isVisible);
  const keyboardHeight = useKeyboardState((state) =>
    state.isVisible ? Math.max(0, state.height) : 0
  );

  const dismiss = useCallback(() => {
    KeyboardController.dismiss();
  }, []);

  return { keyboardHeight, isKeyboardVisible, dismiss };
}

function useKeyboardWeb(): KeyboardState {
  return { keyboardHeight: 0, isKeyboardVisible: false, dismiss: Keyboard.dismiss };
}

export const useKeyboard: () => KeyboardState =
  Platform.OS === 'web' ? useKeyboardWeb : useKeyboardNative;

export default useKeyboard;
