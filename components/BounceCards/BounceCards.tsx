import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { PanResponder, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated';

/** React Native port of React Bits' BounceCards with horizontal swipe and persistent active selection. */

const PATTERN = [1, 0.5, -0.3, -1, 0.2, 0.75, -0.6, 0.35, -0.85, 0.1];
const clamp = (v: number, min: number, max: number) => {
  'worklet';
  return Math.min(max, Math.max(min, v));
};
const clampIndex = (idx: number, count: number) =>
  count <= 0 ? -1 : Math.min(count - 1, Math.max(0, idx));
const TAP_SLOP = 12;
const SWIPE_THRESHOLD = 24;

export interface BounceCardsProps {
  count: number;
  renderCard: (index: number) => React.ReactNode;
  containerWidth?: number;
  containerHeight?: number;
  cardSize?: number;
  spread?: number;
  rotation?: number;
  arc?: number;
  pushDistance?: number;
  hoverScale?: number;
  bounciness?: number;
  animationDelay?: number;
  animationStagger?: number;
  borderWidth?: number;
  borderColor?: string;
  radius?: number;
  shadow?: boolean;
  enableHover?: boolean;
  /** Mirrors the fan for right-to-left layouts. */
  rtl?: boolean;
  /** Controlled or initial fanned card index (defaults to 0 when enableHover is true). */
  activeIndex?: number;
  /** Called whenever the user swipes or taps to select a different card. */
  onActiveIndexChange?: (index: number) => void;
  onCardClick?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
}

interface Slot {
  x: number;
  y: number;
  rotate: number;
}

interface CardProps {
  index: number;
  slot: Slot;
  hovered: SharedValue<number>;
  count: number;
  cardSize: number;
  popDelay: number;
  popConfig: { stiffness: number; damping: number; mass: number };
  moveConfig: { stiffness: number; damping: number; mass: number };
  pushDistance: number;
  hoverScale: number;
  limit: number;
  dir: 1 | -1;
  enableHover: boolean;
  borderWidth: number;
  borderColor: string;
  radius: number;
  shadow: boolean;
  children: React.ReactNode;
}

const BounceCard: React.FC<CardProps> = ({
  index,
  slot,
  hovered,
  count,
  cardSize,
  popDelay,
  popConfig,
  moveConfig,
  pushDistance,
  hoverScale,
  limit,
  dir,
  enableHover,
  borderWidth,
  borderColor,
  radius,
  shadow,
  children,
}) => {
  const popped = useSharedValue(0);

  useEffect(() => {
    popped.value = withDelay(popDelay, withSpring(1, popConfig));
  }, []);

  const x = useDerivedValue(() => {
    const h = enableHover ? hovered.value : -1;
    let target = slot.x;
    if (h >= 0 && index !== h) {
      const side = Math.sign(index - h) * dir;
      target = clamp(slot.x + side * pushDistance, -limit, limit);
    }
    return withSpring(target, moveConfig);
  });
  const y = useDerivedValue(() => {
    const h = enableHover ? hovered.value : -1;
    return withSpring(h === index ? slot.y - cardSize * 0.04 : slot.y, moveConfig);
  });
  const rotate = useDerivedValue(() => {
    const h = enableHover ? hovered.value : -1;
    return withSpring(h === index ? 0 : slot.rotate, moveConfig);
  });
  const lift = useDerivedValue(() => {
    const h = enableHover ? hovered.value : -1;
    return withSpring(h === index ? hoverScale : 1, moveConfig);
  });

  const animatedStyle = useAnimatedStyle(() => ({
    zIndex: hovered.value === index ? count + 1 : index + 1,
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { rotate: `${rotate.value}deg` },
      { scale: Math.max(0, popped.value) * lift.value },
    ],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.card,
        {
          width: cardSize,
          height: cardSize,
          marginLeft: -cardSize / 2,
          marginTop: -cardSize / 2,
          borderWidth: borderWidth,
          borderColor,
          borderRadius: radius,
          backgroundColor: borderColor,
        },
        shadow && styles.shadow,
        animatedStyle,
      ]}
    >
      <View style={styles.face}>{children}</View>
    </Animated.View>
  );
};

export const BounceCards: React.FC<BounceCardsProps> = ({
  count,
  renderCard,
  containerWidth = 400,
  containerHeight = 400,
  cardSize = 200,
  spread = 85,
  rotation = 10,
  arc = 0,
  pushDistance = 160,
  hoverScale = 1.06,
  bounciness = 0.6,
  animationDelay = 0.5,
  animationStagger = 0.06,
  borderWidth = 5,
  borderColor = '#ffffff',
  radius = 25,
  shadow = true,
  enableHover = true,
  rtl = false,
  activeIndex,
  onActiveIndexChange,
  onCardClick,
  style,
}) => {
  const initialActive = enableHover ? clampIndex(activeIndex ?? 0, count) : -1;
  const hovered = useSharedValue(initialActive);
  const hoveredRef = useRef(initialActive);
  const touchLocRef = useRef({ x: 0, y: 0 });
  const dir: 1 | -1 = rtl ? -1 : 1;
  const size = Math.max(10, cardSize);

  const countRef = useRef(count);
  const dirRef = useRef<1 | -1>(dir);
  const onActiveIndexChangeRef = useRef(onActiveIndexChange);
  const onCardClickRef = useRef(onCardClick);

  countRef.current = count;
  dirRef.current = dir;
  onActiveIndexChangeRef.current = onActiveIndexChange;
  onCardClickRef.current = onCardClick;

  const setHovered = useCallback(
    (next: number, notify = false) => {
      const clamped = clampIndex(next, countRef.current);
      if (clamped === hoveredRef.current) return;
      hoveredRef.current = clamped;
      hovered.value = clamped;
      if (notify && clamped >= 0) {
        onActiveIndexChangeRef.current?.(clamped);
      }
    },
    [hovered]
  );

  useEffect(() => {
    if (!enableHover) {
      hoveredRef.current = -1;
      hovered.value = -1;
      return;
    }
    const target = clampIndex(activeIndex ?? hoveredRef.current, count);
    if (target !== hoveredRef.current) {
      hoveredRef.current = target;
      hovered.value = target;
    }
  }, [activeIndex, count, enableHover, hovered]);

  const slots = useMemo<Slot[]>(() => {
    const middle = (count - 1) / 2;
    const reach = Math.max(1, middle);
    return Array.from({ length: count }, (_, i) => {
      const offset = i - middle;
      return {
        x: dir * offset * spread,
        y: arc * (offset / reach) ** 2,
        rotate: rotation * PATTERN[i % PATTERN.length] * dir,
      };
    });
  }, [count, spread, arc, rotation, dir]);

  const b = clamp(bounciness, 0, 1);
  const popConfig = useMemo(
    () => ({ stiffness: 170, damping: 2 * (1 - 0.85 * b) * Math.sqrt(170), mass: 1 }),
    [b]
  );
  const moveConfig = useMemo(
    () => ({ stiffness: 210, damping: 2 * 0.72 * Math.sqrt(210), mass: 1 }),
    []
  );
  const limit = Math.max(0, containerWidth / 2 - size / 2 - 4);

  const pick = useCallback(
    (locationX: number, locationY: number) => {
      const px = locationX - containerWidth / 2;
      const py = locationY - containerHeight / 2;
      const current = hoveredRef.current;

      // Prioritize hitting the currently fanned-forward card first
      if (current >= 0 && slots[current]) {
        const half = size / 2;
        if (
          Math.abs(px - slots[current].x) <= half + 10 &&
          Math.abs(py - slots[current].y) <= half + 14
        ) {
          return current;
        }
      }

      let best = -1;
      let distance = Infinity;
      slots.forEach((slot, i) => {
        const gap = Math.abs(px - slot.x);
        if (gap < distance) {
          distance = gap;
          best = i;
        }
      });
      if (best < 0) return -1;
      const half = size / 2;
      if (Math.abs(py - slots[best].y) > half + 14 || distance > half + 14) return -1;
      return best;
    },
    [slots, containerWidth, containerHeight, size]
  );

  const pickRef = useRef(pick);
  pickRef.current = pick;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dx) > 6 && Math.abs(g.dx) >= Math.abs(g.dy),
        onPanResponderTerminationRequest: (_, g) =>
          Math.abs(g.dy) > Math.abs(g.dx) + 4,
        onPanResponderGrant: (e) => {
          touchLocRef.current = {
            x: e.nativeEvent.locationX,
            y: e.nativeEvent.locationY,
          };
        },
        onPanResponderRelease: (_, g) => {
          const totalCount = countRef.current;
          if (totalCount <= 0) return;

          if (
            Math.abs(g.dx) >= SWIPE_THRESHOLD &&
            Math.abs(g.dx) > Math.abs(g.dy)
          ) {
            const step = g.dx < 0 ? dirRef.current : -dirRef.current;
            const current = hoveredRef.current < 0 ? 0 : hoveredRef.current;
            const next = clampIndex(current + step, totalCount);
            setHovered(next, true);
            return;
          }

          if (Math.abs(g.dx) < TAP_SLOP && Math.abs(g.dy) < TAP_SLOP) {
            const picked = pickRef.current(
              touchLocRef.current.x,
              touchLocRef.current.y
            );
            if (picked < 0) return;
            if (picked === hoveredRef.current) {
              onCardClickRef.current?.(picked);
            } else {
              setHovered(picked, true);
            }
          }
        },
        onPanResponderTerminate: () => {
          // Keep the currently active card fanned and remembered.
        },
      }),
    [setHovered]
  );

  return (
    <View
      style={[{ width: containerWidth, height: containerHeight }, styles.root, style]}
      {...panResponder.panHandlers}
    >
      {slots.map((slot, i) => (
        <BounceCard
          key={i}
          index={i}
          slot={slot}
          hovered={hovered}
          count={count}
          cardSize={size}
          popDelay={(Math.max(0, animationDelay) + i * Math.max(0, animationStagger)) * 1000}
          popConfig={popConfig}
          moveConfig={moveConfig}
          pushDistance={pushDistance}
          hoverScale={clamp(hoverScale, 0.5, 2)}
          limit={limit}
          dir={dir}
          enableHover={enableHover}
          borderWidth={Math.max(0, borderWidth)}
          borderColor={borderColor}
          radius={Math.max(0, radius)}
          shadow={shadow}
        >
          {renderCard(i)}
        </BounceCard>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    alignSelf: 'center',
  },
  card: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    overflow: 'hidden',
  },
  face: {
    flex: 1,
    overflow: 'hidden',
  },
  shadow: {
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
});

export default BounceCards;
