import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { HomeMode } from './HomeModeSwitch';

const AnimatedPath = Animated.createAnimatedComponent(Path);

export const NOTCH_BODY_WIDTH = 192;
export const NOTCH_CRADLE_HEIGHT = 40;
export const NOTCH_NECK_WIDTH = 114;
export const NOTCH_TOP_FLARE = 30;
export const NOTCH_BOTTOM_RADIUS = 20;

const SVG_SIDE_PAD = 42;
const SVG_BOTTOM_PAD = 12;

export function buildLiquidNotchOutline(
  svgWidth: number,
  bodyWidth: number,
  stemHeight: number,
  cradleHeight: number,
  neckWidth: number,
  topFlare: number,
  bottomRadius: number,
  pullX: number,
  dripY: number,
  closed: boolean
): string {
  'worklet';
  const cx = svgWidth / 2;
  const totalH = stemHeight + cradleHeight + dripY;
  const bodyHalf = bodyWidth / 2;
  const r = Math.min(bottomRadius, (cradleHeight + dripY) / 2);

  const cradleCx = cx + pullX;
  const bl = cradleCx - bodyHalf;
  const br = cradleCx + bodyHalf;
  const bodyBottom = totalH;
  const cornerStartY = bodyBottom - r;

  let path: string;

  if (stemHeight < 22) {
    const topLeft = cx - bodyHalf - topFlare;
    const topRight = cx + bodyHalf + topFlare;
    const shoulderEndY = Math.min(
      cornerStartY,
      stemHeight + Math.min(18, cradleHeight * 0.45)
    );

    path = [
      `M ${topLeft.toFixed(2)} 0`,
      `C ${(cx - bodyHalf - topFlare * 0.34).toFixed(2)} 0, ${bl.toFixed(2)} ${(shoulderEndY * 0.25).toFixed(2)}, ${bl.toFixed(2)} ${shoulderEndY.toFixed(2)}`,
      `L ${bl.toFixed(2)} ${cornerStartY.toFixed(2)}`,
      `C ${bl.toFixed(2)} ${(bodyBottom - r * 0.28).toFixed(2)}, ${(bl + r * 0.28).toFixed(2)} ${bodyBottom.toFixed(2)}, ${(bl + r).toFixed(2)} ${bodyBottom.toFixed(2)}`,
      `L ${(br - r).toFixed(2)} ${bodyBottom.toFixed(2)}`,
      `C ${(br - r * 0.28).toFixed(2)} ${bodyBottom.toFixed(2)}, ${br.toFixed(2)} ${(bodyBottom - r * 0.28).toFixed(2)}, ${br.toFixed(2)} ${cornerStartY.toFixed(2)}`,
      `L ${br.toFixed(2)} ${shoulderEndY.toFixed(2)}`,
      `C ${br.toFixed(2)} ${(shoulderEndY * 0.25).toFixed(2)}, ${(cx + bodyHalf + topFlare * 0.34).toFixed(2)} 0, ${topRight.toFixed(2)} 0`,
    ].join(' ');
  } else {
    const neckHalf = neckWidth / 2;
    const topLeft = cx - neckHalf - topFlare;
    const topRight = cx + neckHalf + topFlare;
    const neckLeft = cx - neckHalf;
    const neckRight = cx + neckHalf;

    const earEndY = Math.min(20, stemHeight * 0.42);
    const spreadStartY = Math.max(earEndY + 2, stemHeight - 22);
    const spreadEndY = Math.min(
      cornerStartY,
      stemHeight + Math.min(18, cradleHeight * 0.46)
    );
    const spreadSpan = Math.max(12, spreadEndY - spreadStartY);

    path = [
      `M ${topLeft.toFixed(2)} 0`,
      `C ${(cx - neckHalf - topFlare * 0.36).toFixed(2)} 0, ${neckLeft.toFixed(2)} ${(earEndY * 0.22).toFixed(2)}, ${neckLeft.toFixed(2)} ${earEndY.toFixed(2)}`,
      `L ${neckLeft.toFixed(2)} ${spreadStartY.toFixed(2)}`,
      `C ${neckLeft.toFixed(2)} ${(spreadStartY + spreadSpan * 0.46).toFixed(2)}, ${bl.toFixed(2)} ${(spreadEndY - spreadSpan * 0.46).toFixed(2)}, ${bl.toFixed(2)} ${spreadEndY.toFixed(2)}`,
      `L ${bl.toFixed(2)} ${cornerStartY.toFixed(2)}`,
      `C ${bl.toFixed(2)} ${(bodyBottom - r * 0.28).toFixed(2)}, ${(bl + r * 0.28).toFixed(2)} ${bodyBottom.toFixed(2)}, ${(bl + r).toFixed(2)} ${bodyBottom.toFixed(2)}`,
      `L ${(br - r).toFixed(2)} ${bodyBottom.toFixed(2)}`,
      `C ${(br - r * 0.28).toFixed(2)} ${bodyBottom.toFixed(2)}, ${br.toFixed(2)} ${(bodyBottom - r * 0.28).toFixed(2)}, ${br.toFixed(2)} ${cornerStartY.toFixed(2)}`,
      `L ${br.toFixed(2)} ${spreadEndY.toFixed(2)}`,
      `C ${br.toFixed(2)} ${(spreadEndY - spreadSpan * 0.46).toFixed(2)}, ${neckRight.toFixed(2)} ${(spreadStartY + spreadSpan * 0.46).toFixed(2)}, ${neckRight.toFixed(2)} ${spreadStartY.toFixed(2)}`,
      `L ${neckRight.toFixed(2)} ${earEndY.toFixed(2)}`,
      `C ${neckRight.toFixed(2)} ${(earEndY * 0.22).toFixed(2)}, ${(cx + neckHalf + topFlare * 0.36).toFixed(2)} 0, ${topRight.toFixed(2)} 0`,
    ].join(' ');
  }

  return closed ? `${path} Z` : path;
}

export function buildNotchRimSheenPath(
  svgWidth: number,
  bodyWidth: number,
  stemHeight: number,
  cradleHeight: number,
  bottomRadius: number,
  pullX: number,
  dripY: number
): string {
  'worklet';
  const cx = svgWidth / 2 + pullX;
  const totalH = stemHeight + cradleHeight + dripY - 1.5;
  const halfInner = Math.max(24, bodyWidth / 2 - bottomRadius * 0.72);
  const startX = cx - halfInner;
  const endX = cx + halfInner;
  const liftY = totalH - 1;
  return `M ${startX.toFixed(2)} ${liftY.toFixed(2)} Q ${cx.toFixed(2)} ${(totalH + 0.8).toFixed(2)} ${endX.toFixed(2)} ${liftY.toFixed(2)}`;
}

interface LiquidNotchHeaderProps {
  mode: HomeMode;
  isDarkMode: boolean;
  isArabic: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export const LiquidNotchHeader: React.FC<LiquidNotchHeaderProps> = ({
  mode,
  isDarkMode,
  isArabic,
  children,
  style,
}) => {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();

  const stemHeight = useMemo(
    () => (insets.top > 0 ? insets.top + 2 : 4),
    [insets.top]
  );

  const svgWidth = NOTCH_BODY_WIDTH + SVG_SIDE_PAD * 2;
  const svgHeight = stemHeight + NOTCH_CRADLE_HEIGHT + SVG_BOTTOM_PAD;

  const isNormal = mode === 'normal';
  const isDarkSpongy = !isNormal && isDarkMode;

  const fillColor = isDarkSpongy ? '#181922' : '#18042B';
  const rimStroke = isDarkSpongy
    ? 'rgba(219, 212, 253, 0.22)'
    : 'rgba(255, 255, 255, 0.08)';
  const sheenStroke = isDarkSpongy
    ? 'rgba(219, 212, 253, 0.28)'
    : 'rgba(192, 132, 252, 0.32)';

  const pullX = useSharedValue(0);
  const dripY = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      pullX.value = 0;
      dripY.value = 0;
      return;
    }
    const dir = mode === 'normal' ? 1 : -1;
    const rtlSign = isArabic ? -1 : 1;
    const impulse = dir * rtlSign * 5.2;

    pullX.value = withSequence(
      withTiming(impulse, { duration: 110, easing: Easing.out(Easing.cubic) }),
      withSpring(0, { damping: 16, stiffness: 210, mass: 0.7 })
    );
    dripY.value = withSequence(
      withTiming(2.8, { duration: 115, easing: Easing.out(Easing.cubic) }),
      withSpring(0, { damping: 15, stiffness: 220, mass: 0.65 })
    );
  }, [dripY, isArabic, mode, pullX, reducedMotion]);

  const fillAnimatedProps = useAnimatedProps(() => ({
    d: buildLiquidNotchOutline(
      svgWidth,
      NOTCH_BODY_WIDTH,
      stemHeight,
      NOTCH_CRADLE_HEIGHT,
      NOTCH_NECK_WIDTH,
      NOTCH_TOP_FLARE,
      NOTCH_BOTTOM_RADIUS,
      pullX.value,
      dripY.value,
      true
    ),
  }));

  const rimAnimatedProps = useAnimatedProps(() => ({
    d: buildLiquidNotchOutline(
      svgWidth,
      NOTCH_BODY_WIDTH,
      stemHeight,
      NOTCH_CRADLE_HEIGHT,
      NOTCH_NECK_WIDTH,
      NOTCH_TOP_FLARE,
      NOTCH_BOTTOM_RADIUS,
      pullX.value,
      dripY.value,
      false
    ),
  }));

  const sheenAnimatedProps = useAnimatedProps(() => ({
    d: buildNotchRimSheenPath(
      svgWidth,
      NOTCH_BODY_WIDTH,
      stemHeight,
      NOTCH_CRADLE_HEIGHT,
      NOTCH_BOTTOM_RADIUS,
      pullX.value,
      dripY.value
    ),
  }));

  const contentAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: pullX.value * 0.45 },
      { translateY: dripY.value * 0.35 },
    ],
  }));

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlay, { height: stemHeight + NOTCH_CRADLE_HEIGHT + SVG_BOTTOM_PAD }, style]}
    >
      <View
        pointerEvents="box-none"
        style={[
          styles.notchWrap,
          { width: svgWidth, height: svgHeight },
        ]}
      >
        <View
          pointerEvents="none"
          style={[
            styles.svgWrap,
            isNormal ? styles.normalShadow : isDarkSpongy ? styles.darkShadow : styles.lightShadow,
          ]}
        >
          <Svg width={svgWidth} height={svgHeight} viewBox={`0 0 ${svgWidth} ${svgHeight}`}>
            <AnimatedPath
              animatedProps={fillAnimatedProps}
              fill={fillColor}
            />
            <AnimatedPath
              animatedProps={rimAnimatedProps}
              fill="none"
              stroke={rimStroke}
              strokeWidth={1}
              strokeLinecap="round"
            />
            <AnimatedPath
              animatedProps={sheenAnimatedProps}
              fill="none"
              stroke={sheenStroke}
              strokeWidth={1.1}
              strokeLinecap="round"
            />
          </Svg>
        </View>

        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.contentSlot,
            {
              top: stemHeight,
              height: NOTCH_CRADLE_HEIGHT,
              width: NOTCH_BODY_WIDTH,
            },
            contentAnimatedStyle,
          ]}
        >
          {children}
        </Animated.View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 60,
  },
  notchWrap: {
    position: 'relative',
    alignItems: 'center',
  },
  svgWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  normalShadow: {
    shadowColor: '#18042B',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 6,
  },
  darkShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.36,
    shadowRadius: 8,
    elevation: 6,
  },
  lightShadow: {
    shadowColor: '#18042B',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 6,
  },
  contentSlot: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
