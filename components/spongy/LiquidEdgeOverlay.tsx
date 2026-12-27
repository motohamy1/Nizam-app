import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, {
  type SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
} from 'react-native-reanimated';
import {
  buildLiquidMeniscusPath,
  clampNum,
  smoothstep,
  type LiquidVariantConfig,
} from './liquidDragMath';

const AnimatedPath = Animated.createAnimatedComponent(Path);

interface LiquidEdgeOverlayProps {
  width: number;
  height: number;
  progress: SharedValue<number>;
  velocity: SharedValue<number>;
  pointerY: SharedValue<number>;
  config: LiquidVariantConfig;
  rtl?: boolean;
  distortion?: number;
  dispersion?: number;
  shine?: number;
  edgeColorA?: string;
  edgeColorB?: string;
  sheenColor?: string;
}

/**
 * Renders the curved meniscus edge with dual chromatic ribbons and a core
 * gleam ridge (trimmed from 7 to 3 SVG paths for smoother swipe frame times).
 */
export const LiquidEdgeOverlay: React.FC<LiquidEdgeOverlayProps> = React.memo(({
  width,
  height,
  progress,
  velocity,
  pointerY,
  config,
  rtl = false,
  distortion,
  dispersion,
  shine,
  edgeColorA,
  edgeColorB,
  sheenColor,
}) => {
  const dist = distortion ?? config.distortion;
  const disp = dispersion ?? config.dispersion;
  const sh = shine ?? config.shine;
  const colA = edgeColorA ?? config.accentA;
  const colB = edgeColorB ?? config.accentB;
  const sheen = sheenColor ?? config.sheenColor;
  const thickness = config.edgeThickness;

  const containerStyle = useAnimatedStyle(() => {
    const p = progress.value - Math.floor(progress.value);
    const amount = smoothstep(0.0, 0.14, Math.min(p, 1.0 - p));
    return {
      opacity: amount > 0.004 ? 1 : 0,
    };
  });

  const dispLeftProps = useAnimatedProps(() => {
    const p = progress.value - Math.floor(progress.value);
    const amount = smoothstep(0.0, 0.18, Math.min(p, 1.0 - p));
    const speed = clampNum(velocity.value, -3, 3);
    const split = (4.5 + Math.abs(speed) * 3.8) * disp * amount;
    return {
      d: buildLiquidMeniscusPath(
        width,
        height,
        p,
        velocity.value,
        pointerY.value,
        dist,
        rtl,
        -split,
        'none'
      ),
      strokeWidth: Math.max(2, thickness * 0.28 * disp),
      strokeOpacity: clampNum(0.5 * disp * amount, 0, 0.72),
    };
  });

  const dispRightProps = useAnimatedProps(() => {
    const p = progress.value - Math.floor(progress.value);
    const amount = smoothstep(0.0, 0.18, Math.min(p, 1.0 - p));
    const speed = clampNum(velocity.value, -3, 3);
    const split = (4.5 + Math.abs(speed) * 3.8) * disp * amount;
    return {
      d: buildLiquidMeniscusPath(
        width,
        height,
        p,
        velocity.value,
        pointerY.value,
        dist,
        rtl,
        split,
        'none'
      ),
      strokeWidth: Math.max(2, thickness * 0.28 * disp),
      strokeOpacity: clampNum(0.5 * disp * amount, 0, 0.72),
    };
  });

  const coreGleamProps = useAnimatedProps(() => {
    const p = progress.value - Math.floor(progress.value);
    const amount = smoothstep(0.0, 0.18, Math.min(p, 1.0 - p));
    return {
      d: buildLiquidMeniscusPath(
        width,
        height,
        p,
        velocity.value,
        pointerY.value,
        dist,
        rtl,
        0,
        'none'
      ),
      strokeWidth: Math.max(2, thickness * 0.24),
      strokeOpacity: clampNum(config.highlightOpacity * sh * amount, 0, 0.85),
    };
  });

  if (width <= 0 || height <= 0) return null;

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, containerStyle]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <AnimatedPath animatedProps={dispLeftProps} fill="none" stroke={colA} strokeLinecap="round" />
          <AnimatedPath animatedProps={dispRightProps} fill="none" stroke={colB} strokeLinecap="round" />
          <AnimatedPath animatedProps={coreGleamProps} fill="none" stroke={sheen} strokeLinecap="round" />
        </Svg>
      </View>
    </Animated.View>
  );
});
LiquidEdgeOverlay.displayName = 'LiquidEdgeOverlay';
