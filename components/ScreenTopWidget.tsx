import React from 'react';
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import useTheme from '@/hooks/useTheme';

interface ScreenTopWidgetProps {
  children: React.ReactNode;
  backgroundColor?: string;
  bottomPadding?: number;
  borderRadius?: number;
  showTexture?: boolean;
  overscrollFill?: boolean;
  borderColor?: string;
  shadowColor?: string;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

/**
 * Shared edge-to-edge immersive top widget pattern (matching HomeTopWidget & PlannerTopWidget):
 * extends behind the device status bar and wraps only the screen's top header elements,
 * so its height naturally adapts to each screen's content.
 */
export const ScreenTopWidget: React.FC<ScreenTopWidgetProps> = ({
  children,
  backgroundColor,
  bottomPadding = 12,
  borderRadius = 30,
  showTexture = true,
  overscrollFill = false,
  borderColor: borderColorOverride,
  shadowColor: shadowColorOverride,
  style,
  contentStyle,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDarkMode } = useTheme();

  const isCustomBg = Boolean(backgroundColor);
  const surfaceColor = backgroundColor ?? (isDarkMode ? colors.surface : '#FAF8F5');
  const borderColor =
    borderColorOverride ??
    (isCustomBg
      ? 'rgba(24, 4, 43, 0.16)'
      : isDarkMode
        ? 'rgba(255, 255, 255, 0.08)'
        : 'rgba(30, 27, 24, 0.06)');
  const shadowColor = shadowColorOverride ?? (isCustomBg ? '#3B0E4C' : isDarkMode ? '#000000' : '#1A1815');
  const topPadding = Math.max(
    insets.top > 0 ? insets.top + 6 : Platform.OS === 'android' ? 24 : 10,
    Platform.OS === 'android' ? 24 : 10
  );

  return (
    <View
      style={[
        styles.shadowWrapper,
        {
          borderBottomLeftRadius: borderRadius,
          borderBottomRightRadius: borderRadius,
          shadowColor,
          shadowOpacity: isCustomBg ? 0.24 : isDarkMode ? 0.34 : 0.08,
        },
        style,
      ]}
    >
      {overscrollFill && (
        <View
          pointerEvents="none"
          style={[styles.overscrollFill, { backgroundColor: surfaceColor }]}
        />
      )}
      <View
        style={[
          styles.container,
          {
            backgroundColor: surfaceColor,
            borderBottomLeftRadius: borderRadius,
            borderBottomRightRadius: borderRadius,
            borderBottomColor: borderColor,
            borderLeftColor: borderColor,
            borderRightColor: borderColor,
            paddingTop: topPadding,
            paddingBottom: bottomPadding,
          },
          contentStyle,
        ]}
      >
        {showTexture && !isDarkMode && !isCustomBg && (
          <Image
            source={require('@/assets/images/grain.png')}
            contentFit="cover"
            style={[StyleSheet.absoluteFill, styles.grain]}
          />
        )}

        <LinearGradient
          colors={
            isCustomBg
              ? ['rgba(255, 255, 255, 0.14)', 'rgba(255, 255, 255, 0.02)', 'transparent']
              : isDarkMode
                ? ['rgba(255, 255, 255, 0.06)', 'rgba(255, 255, 255, 0.01)', 'transparent']
                : ['rgba(255, 255, 255, 0.68)', 'rgba(255, 255, 255, 0.16)', 'transparent']
          }
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 0.85 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  shadowWrapper: {
    position: 'relative',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
    elevation: 5,
    backgroundColor: 'transparent',
    zIndex: 10,
  },
  overscrollFill: {
    position: 'absolute',
    top: -600,
    left: 0,
    right: 0,
    height: 600,
  },
  container: {
    overflow: 'hidden',
    position: 'relative',
    borderBottomWidth: 1,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  grain: {
    opacity: 0.2,
  },
});

export default ScreenTopWidget;
