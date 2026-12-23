import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAnimatedKeyboard } from './useAnimatedKeyboard';

interface KeyboardBottomInsetProps {
  closedPadding?: number;
  openedPadding?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

export const KeyboardBottomInset: React.FC<KeyboardBottomInsetProps> = ({
  closedPadding = 16,
  openedPadding = 8,
  style,
  children,
}) => {
  const insets = useSafeAreaInsets();
  const { progress } = useAnimatedKeyboard();
  const restPadding = Math.max(insets.bottom, closedPadding);

  const animatedStyle = useAnimatedStyle(() => ({
    paddingBottom: interpolate(
      progress.value,
      [0, 1],
      [restPadding, openedPadding],
      Extrapolation.CLAMP
    ),
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
};
