import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useAnimatedKeyboard } from './useAnimatedKeyboard';

interface KeyboardScreenContainerProps {
  extraBottomOffset?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

export const KeyboardScreenContainer: React.FC<KeyboardScreenContainerProps> = ({
  extraBottomOffset = 0,
  style,
  children,
}) => {
  const { height } = useAnimatedKeyboard();

  const animatedStyle = useAnimatedStyle(() => ({
    paddingBottom: height.value > 0 ? height.value + extraBottomOffset : 0,
  }));

  return (
    <Animated.View style={[styles.container, style, animatedStyle]}>
      {children}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
