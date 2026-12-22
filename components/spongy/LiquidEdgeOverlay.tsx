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
 * Renders the React Bits LiquidDrag curved meniscus edge, chromatic RGB/pastel
 * dispersion ribbons, and velocity-reactive specular gleam ridge via SVG on the UI thread.
 */
export const LiquidEdgeOverlay: React.FC<LiquidEdgeOverlayProps> = ({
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

  const shadowBandProps = useAnimatedProps(() => {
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
        rtl ? 8 : -8,
        'none'
      ),
      strokeWidth: thickness * 1.35,
      strokeOpacity: 0.18 * amount,
    };
  });

  const bandProps = useAnimatedProps(() => {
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
      strokeWidth: thickness * (0.9 + 0.3 * amount),
      strokeOpacity: config.bandOpacity * amount * sh,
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
      strokeWidth: Math.max(2, thickness * 0.22 * disp),
      strokeOpacity: clampNum(0.46 * disp * amount, 0, 0.72),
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
      strokeWidth: Math.max(2, thickness * 0.22 * disp),
      strokeOpacity: clampNum(0.46 * disp * amount, 0, 0.72),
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
      strokeWidth: Math.max(1.5, thickness * 0.14),
      strokeOpacity: clampNum(config.highlightOpacity * sh * amount, 0, 0.85),
    };
  });

  const leadingGlintProps = useAnimatedProps(() => {
    const p = progress.value - Math.floor(progress.value);
    const amount = smoothstep(0.0, 0.18, Math.min(p, 1.0 - p));
    const speed = clampNum(velocity.value, -3, 3);
    const glint = smoothstep(-1.25, 1.25, rtl ? -speed : speed);
    const offset = -thickness * 0.34;
    return {
      d: buildLiquidMeniscusPath(
        width,
        height,
        p,
        velocity.value,
        pointerY.value,
        dist,
        rtl,
        offset,
        'none'
      ),
      strokeWidth: Math.max(1, thickness * 0.08),
      strokeOpacity: clampNum((0.35 * (1 - glint) + 0.06 * glint) * sh * amount, 0, 0.65),
    };
  });

  const trailingGlintProps = useAnimatedProps(() => {
    const p = progress.value - Math.floor(progress.value);
    const amount = smoothstep(0.0, 0.18, Math.min(p, 1.0 - p));
    const speed = clampNum(velocity.value, -3, 3);
    const glint = smoothstep(-1.25, 1.25, rtl ? -speed : speed);
    const offset = thickness * 0.42;
    return {
      d: buildLiquidMeniscusPath(
        width,
        height,
        p,
        velocity.value,
        pointerY.value,
        dist,
        rtl,
        offset,
        'none'
      ),
      strokeWidth: Math.max(1, thickness * 0.09),
      strokeOpacity: clampNum((0.06 * (1 - glint) + 0.36 * glint) * sh * amount, 0, 0.65),
    };
  });

  if (width <= 0 || height <= 0) return null;

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, containerStyle]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <AnimatedPath animatedProps={shadowBandProps} fill="none" stroke="#0E0F14" strokeLinecap="round" />
          <AnimatedPath animatedProps={bandProps} fill="none" stroke={sheen} strokeLinecap="round" />
          <AnimatedPath animatedProps={dispLeftProps} fill="none" stroke={colA} strokeLinecap="round" />
          <AnimatedPath animatedProps={dispRightProps} fill="none" stroke={colB} strokeLinecap="round" />
          <AnimatedPath animatedProps={leadingGlintProps} fill="none" stroke={sheen} strokeLinecap="round" />
          <AnimatedPath animatedProps={trailingGlintProps} fill="none" stroke={sheen} strokeLinecap="round" />
          <AnimatedPath animatedProps={coreGleamProps} fill="none" stroke={sheen} strokeLinecap="round" />
        </Svg>
      </View>
    </Animated.View>
  );
};
