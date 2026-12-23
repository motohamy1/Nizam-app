import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAnimatedKeyboard } from './useAnimatedKeyboard';

export type KeyboardModalVariant = 'sheet' | 'floating' | 'dialog';

export interface KeyboardModalSheetProps {
  visible: boolean;
  onClose: () => void;
  variant?: KeyboardModalVariant;
  animationType?: 'slide' | 'fade' | 'none';
  backdropColor?: string;
  dismissOnBackdropPress?: boolean;
  topClearance?: number;
  closedTopRatio?: number;
  floatingGap?: number;
  horizontalPadding?: number;
  onShow?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

const KeyboardModalBody: React.FC<Omit<KeyboardModalSheetProps, 'visible' | 'animationType' | 'onShow'>> = ({
  onClose,
  variant = 'sheet',
  backdropColor = 'rgba(0, 0, 0, 0.55)',
  dismissOnBackdropPress = true,
  topClearance = 12,
  closedTopRatio,
  floatingGap = 10,
  horizontalPadding,
  contentStyle,
  children,
}) => {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const { height, progress } = useAnimatedKeyboard();

  const resolvedHorizontalPadding =
    horizontalPadding ?? (variant === 'sheet' ? 0 : 16);
  const openTopPadding = insets.top + topClearance;
  const closedTopPadding =
    variant === 'sheet' && closedTopRatio !== undefined
      ? Math.max(openTopPadding, closedTopRatio * screenHeight)
      : openTopPadding;
  const restingFloatingBottom = Math.max(insets.bottom, 16);
  const restingDialogBottom = insets.bottom + 12;

  const animatedStyle = useAnimatedStyle(() => {
    if (variant === 'floating') {
      return {
        paddingTop: openTopPadding,
        paddingBottom: Math.max(height.value + floatingGap, restingFloatingBottom),
      };
    }
    if (variant === 'dialog') {
      return {
        paddingTop: openTopPadding,
        paddingBottom: Math.max(height.value + 12, restingDialogBottom),
      };
    }
    const paddingTop =
      closedTopPadding > openTopPadding
        ? interpolate(
            progress.value,
            [0, 1],
            [closedTopPadding, openTopPadding],
            Extrapolation.CLAMP
          )
        : openTopPadding;
    return {
      paddingTop,
      paddingBottom: height.value,
    };
  });

  const variantStyle =
    variant === 'dialog'
      ? styles.dialogContainer
      : styles.bottomContainer;

  return (
    <View style={styles.root}>
      <Pressable
        style={[StyleSheet.absoluteFill, { backgroundColor: backdropColor }]}
        onPress={dismissOnBackdropPress ? onClose : undefined}
      />
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.container,
          variantStyle,
          { paddingHorizontal: resolvedHorizontalPadding },
          animatedStyle,
          contentStyle,
        ]}
      >
        {children}
      </Animated.View>
    </View>
  );
};

export const KeyboardModalSheet: React.FC<KeyboardModalSheetProps> = ({
  visible,
  animationType,
  onShow,
  onClose,
  ...rest
}) => {
  if (!visible) return null;

  const resolvedAnimationType =
    animationType ?? (rest.variant === 'floating' || rest.variant === 'dialog' ? 'fade' : 'slide');

  return (
    <Modal
      visible={visible}
      transparent
      animationType={resolvedAnimationType}
      onRequestClose={onClose}
      onShow={onShow}
      statusBarTranslucent
      navigationBarTranslucent
      hardwareAccelerated
    >
      <KeyboardModalBody onClose={onClose} {...rest} />
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    flex: 1,
    width: '100%',
  },
  bottomContainer: {
    justifyContent: 'flex-end',
  },
  dialogContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});
