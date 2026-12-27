import React, { useEffect, useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

export interface CardParticleFieldProps {
  progress?: number;
  isRunning?: boolean;
  isCountDown?: boolean;
}

interface StardustParticle {
  id: number;
  xRatio: number;
  yRatio: number;
  size: number;
  shape: 'round' | 'square';
  color: string;
  opacity: number;
  layer: 'back' | 'front';
}

function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

// Reduced from 460 SVG nodes across 3 layers to 36 stratified dots across 2
// static layers, clipped via a bottom-up reveal mask so timer ticks never
// rebuild SVG elements.
const STARDUST_COLORS = [
  '#4C1D95',
  '#6D28D9',
  '#7C3AED',
  '#9333EA',
  '#A855F7',
  '#C084FC',
  '#E9D5FF',
  '#AFE607',
  '#FFFFFF',
];

const STATIC_PARTICLES: StardustParticle[] = (() => {
  const rand = seededRandom(1088);
  const cols = 6;
  const rows = 6;
  const cellW = 0.94 / cols;
  const cellH = 0.94 / rows;
  const list: StardustParticle[] = [];
  let id = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const color = STARDUST_COLORS[Math.floor(rand() * STARDUST_COLORS.length)];
      const isSpark = color === '#E9D5FF' || color === '#AFE607' || color === '#FFFFFF';
      list.push({
        id,
        xRatio: 0.03 + c * cellW + rand() * cellW,
        yRatio: 0.03 + r * cellH + rand() * cellH,
        size: isSpark ? 2.1 : 1.5 + rand() * 0.5,
        shape: rand() < 0.35 ? 'square' : 'round',
        color,
        opacity: isSpark ? 0.9 : 0.58 + rand() * 0.3,
        layer: id % 2 === 0 ? 'front' : 'back',
      });
      id++;
    }
  }
  return list;
})();

const BACK_PARTICLES = STATIC_PARTICLES.filter((p) => p.layer === 'back');
const FRONT_PARTICLES = STATIC_PARTICLES.filter((p) => p.layer === 'front');

const StaticDotsSvg = React.memo(
  ({
    particles,
    width,
    height,
  }: {
    particles: StardustParticle[];
    width: number;
    height: number;
  }) => (
    <Svg width={width} height={height}>
      {particles.map((p) => {
        const px = p.xRatio * width;
        const py = p.yRatio * height;
        if (p.shape === 'square') {
          const half = p.size / 2;
          return (
            <Rect
              key={p.id}
              x={px - half}
              y={py - half}
              width={p.size}
              height={p.size}
              fill={p.color}
              opacity={p.opacity}
            />
          );
        }
        return (
          <Circle
            key={p.id}
            cx={px}
            cy={py}
            r={p.size / 2}
            fill={p.color}
            opacity={p.opacity}
          />
        );
      })}
    </Svg>
  )
);
StaticDotsSvg.displayName = 'StaticDotsSvg';

export const CardParticleField: React.FC<CardParticleFieldProps> = React.memo(
  ({ progress = 0, isRunning = false, isCountDown = true }) => {
    const [cardSize, setCardSize] = useState({ width: 0, height: 0 });

    const handleLayout = (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      if (width > 0 && height > 0 && (width !== cardSize.width || height !== cardSize.height)) {
        setCardSize({ width, height });
      }
    };

    const sway = useSharedValue(0);
    const driftY = useSharedValue(0);
    const shimmer = useSharedValue(0.88);

    useEffect(() => {
      if (isRunning) {
        sway.value = withRepeat(
          withSequence(
            withTiming(4, { duration: 1600, easing: Easing.inOut(Easing.sin) }),
            withTiming(-4, { duration: 1600, easing: Easing.inOut(Easing.sin) })
          ),
          -1,
          true
        );
        driftY.value = withRepeat(
          withSequence(
            withTiming(-2.5, { duration: 1400, easing: Easing.inOut(Easing.ease) }),
            withTiming(2, { duration: 1400, easing: Easing.inOut(Easing.ease) })
          ),
          -1,
          true
        );
        shimmer.value = withRepeat(
          withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.sin) }),
          -1,
          true
        );
      } else {
        cancelAnimation(sway);
        cancelAnimation(driftY);
        cancelAnimation(shimmer);
        sway.value = 0;
        driftY.value = 0;
        shimmer.value = 0.85;
      }
      return () => {
        cancelAnimation(sway);
        cancelAnimation(driftY);
        cancelAnimation(shimmer);
      };
    }, [isRunning, sway, driftY, shimmer]);

    const frontStyle = useAnimatedStyle(() => ({
      transform: [{ translateX: sway.value }, { translateY: driftY.value }],
      opacity: shimmer.value,
    }));

    const backStyle = useAnimatedStyle(() => ({
      transform: [{ translateX: -sway.value * 0.5 }, { translateY: -driftY.value * 0.4 }],
    }));

    const validProgress = clamp(progress, 0, 1);
    const showEmpty = isCountDown && validProgress === 0 && !isRunning;

    const revealStyle = useMemo(
      () =>
        isCountDown
          ? {
              height: `${Math.round(validProgress * 100)}%` as `${number}%`,
              position: 'absolute' as const,
              left: 0,
              right: 0,
              bottom: 0,
              overflow: 'hidden' as const,
            }
          : StyleSheet.absoluteFill,
      [isCountDown, validProgress]
    );

    if (showEmpty || cardSize.width <= 0 || cardSize.height <= 0) {
      return (
        <View
          onLayout={handleLayout}
          style={[StyleSheet.absoluteFill, styles.container]}
          pointerEvents="none"
        />
      );
    }

    return (
      <View
        onLayout={handleLayout}
        style={[StyleSheet.absoluteFill, styles.container]}
        pointerEvents="none"
      >
        <View style={revealStyle} pointerEvents="none">
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: cardSize.height,
            }}
          >
            <Animated.View style={[StyleSheet.absoluteFill, backStyle]} pointerEvents="none">
              <StaticDotsSvg
                particles={BACK_PARTICLES}
                width={cardSize.width}
                height={cardSize.height}
              />
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, frontStyle]} pointerEvents="none">
              <StaticDotsSvg
                particles={FRONT_PARTICLES}
                width={cardSize.width}
                height={cardSize.height}
              />
            </Animated.View>
          </View>
        </View>
      </View>
    );
  }
);
CardParticleField.displayName = 'CardParticleField';

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    zIndex: 1,
  },
});

export default CardParticleField;
