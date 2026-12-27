import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  type SharedValue,
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { LiquidEdgeOverlay } from './LiquidEdgeOverlay';
import {
  LIQUID_VARIANTS,
  clampNum,
  liquidSpringStep,
  momentumReleaseEase,
  smoothstep,
} from './liquidDragMath';

interface LiquidPageLockContextValue {
  setLocked: (id: string, locked: boolean) => void;
}

const LiquidPageLockContext = createContext<LiquidPageLockContextValue>({
  setLocked: () => {},
});

export function useLiquidPageLock(lockId: string) {
  const ctx = useContext(LiquidPageLockContext);
  const setLocked = useCallback(
    (locked: boolean) => {
      ctx.setLocked(lockId, locked);
    },
    [ctx, lockId]
  );
  useEffect(() => {
    return () => {
      ctx.setLocked(lockId, false);
    };
  }, [ctx, lockId]);
  return setLocked;
}

interface LiquidTabPagerProps {
  activeIndex: 0 | 1;
  onIndexChange: (index: 0 | 1) => void;
  firstPage: React.ReactNode;
  secondPage: React.ReactNode;
  isArabic?: boolean;
  enabled?: boolean;
  backgroundColor?: string;
  veilColor?: string;
  edgeColorA?: string;
  edgeColorB?: string;
  sheenColor?: string;
  onDragProgressChange?: (progress: number) => void;
  progressValue?: SharedValue<number>;
}

export const LiquidTabPager: React.FC<LiquidTabPagerProps> = ({
  activeIndex,
  onIndexChange,
  firstPage,
  secondPage,
  isArabic = false,
  enabled = true,
  backgroundColor = '#0E0F14',
  veilColor = 'rgba(14, 15, 20, 0.24)',
  edgeColorA,
  edgeColorB,
  sheenColor,
  onDragProgressChange,
  progressValue,
}) => {
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const config = LIQUID_VARIANTS.portal;

  const [layout, setLayout] = useState({ width: winWidth, height: winHeight });
  const [locks, setLocks] = useState<Record<string, boolean>>({});
  const [isDraggingPage, setIsDraggingPage] = useState(false);

  const lockMapRef = useRef<Record<string, boolean>>({});
  const hasLock = Object.values(locks).some(Boolean);

  const setLocked = useCallback((id: string, locked: boolean) => {
    const prev = Boolean(lockMapRef.current[id]);
    if (prev === locked) return;
    if (locked) {
      lockMapRef.current[id] = true;
    } else {
      delete lockMapRef.current[id];
    }
    setLocks({ ...lockMapRef.current });
  }, []);

  const lockCtxValue = useMemo(() => ({ setLocked }), [setLocked]);

  const progress = useSharedValue<number>(activeIndex);
  const target = useSharedValue<number>(activeIndex);
  const velocity = useSharedValue<number>(0);
  const pointerY = useSharedValue<number>(0.5);
  const isDragging = useSharedValue<number>(0);
  const tweenActive = useSharedValue<number>(0);
  const tweenFrom = useSharedValue<number>(activeIndex);
  const tweenTo = useSharedValue<number>(activeIndex);
  const tweenStartMs = useSharedValue<number>(0);
  const tweenLengthMs = useSharedValue<number>(0);
  const tweenMomentum = useSharedValue<number>(-1);
  const crossedThreshold = useSharedValue<number>(0);

  const dragOrigin = useSharedValue<number>(activeIndex);
  const dragSpeed = useSharedValue<number>(0);
  const lastDragTime = useSharedValue<number>(0);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fireHapticLight = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  const fireHapticTick = useCallback(() => {
    Haptics.selectionAsync();
  }, []);

  const notifyIndex = useCallback(
    (next: 0 | 1) => {
      if (!mountedRef.current) return;
      onIndexChange(next);
    },
    [onIndexChange]
  );

  const notifyProgress = useCallback(
    (p: number) => {
      if (!mountedRef.current) return;
      onDragProgressChange?.(p);
    },
    [onDragProgressChange]
  );

  const notifyDragActive = useCallback((active: boolean) => {
    if (!mountedRef.current) return;
    setIsDraggingPage(active);
  }, []);

  const startTween = useCallback(
    (to: 0 | 1, release: boolean) => {
      'worklet';
      const lead = target.value - progress.value;
      target.value = to;
      const dist = Math.min(1, Math.abs(to - progress.value));
      if (reducedMotion || dist < 0.002) {
        progress.value = to;
        velocity.value = 0;
        tweenActive.value = 0;
        return;
      }
      const durationMs =
        Math.max(0.18, config.duration) * (release ? 760 : 940 * Math.sqrt(dist));
      tweenFrom.value = progress.value;
      tweenTo.value = to;
      tweenStartMs.value = Date.now();
      tweenLengthMs.value = durationMs;
      tweenMomentum.value =
        release && dist > 0 ? clampNum((1.38 * lead) / (to - progress.value), 0, 1) : -1;
      tweenActive.value = 1;
    },
    [config.duration, progress, reducedMotion, target, tweenActive, tweenFrom, tweenLengthMs, tweenMomentum, tweenStartMs, tweenTo, velocity]
  );

  const hasProgressCb = Boolean(onDragProgressChange);
  const frameCallbackRef = useRef<{ setActive: (active: boolean) => void } | null>(null);
  const setFrameActive = useCallback((active: boolean) => {
    frameCallbackRef.current?.setActive(active);
  }, []);

  const frameCallback = useFrameCallback((frameInfo) => {
    'worklet';
    const dt = clampNum((frameInfo.timeSincePreviousFrame ?? 16.6) / 1000, 0.001, 0.05);
    const before = progress.value;

    if (isDragging.value === 1 && !reducedMotion) {
      const next = liquidSpringStep(progress.value, velocity.value, target.value, dt, 20);
      progress.value = next.position;
      velocity.value = next.velocity;
    } else if (tweenActive.value === 1) {
      const elapsed = Date.now() - tweenStartMs.value;
      const t = tweenLengthMs.value <= 0 ? 1 : clampNum(elapsed / tweenLengthMs.value, 0, 1);
      const ease = momentumReleaseEase(t, tweenMomentum.value >= 0 ? tweenMomentum.value : null);
      progress.value = tweenFrom.value + (tweenTo.value - tweenFrom.value) * ease;
      const rawVel = (progress.value - before) / dt;
      velocity.value += (rawVel - velocity.value) * (1 - Math.exp(-dt / 0.035));
      if (t >= 1) {
        progress.value = tweenTo.value;
        target.value = tweenTo.value;
        velocity.value = 0;
        tweenActive.value = 0;
        runOnJS(setFrameActive)(false);
      }
    } else {
      runOnJS(setFrameActive)(false);
    }
    if (progressValue) {
      progressValue.value = progress.value;
    }
    if (hasProgressCb && (isDragging.value === 1 || tweenActive.value === 1)) {
      runOnJS(notifyProgress)(progress.value);
    }
  }, false);
  frameCallbackRef.current = frameCallback;

  useEffect(() => {
    if (isDragging.value === 1) return;
    if (Math.abs(target.value - activeIndex) < 0.001 && Math.abs(progress.value - activeIndex) < 0.001) {
      return;
    }
    if (reducedMotion) {
      progress.value = withTiming(activeIndex, { duration: 160 });
      target.value = activeIndex;
      velocity.value = 0;
      tweenActive.value = 0;
      setFrameActive(false);
      if (progressValue) {
        progressValue.value = activeIndex;
      }
      return;
    }
    const lead = target.value - progress.value;
    target.value = activeIndex;
    const dist = Math.min(1, Math.abs(activeIndex - progress.value));
    tweenFrom.value = progress.value;
    tweenTo.value = activeIndex;
    tweenStartMs.value = Date.now();
    tweenLengthMs.value = Math.max(220, config.duration * 920 * Math.sqrt(Math.max(0.15, dist)));
    tweenMomentum.value = -1;
    if (Math.abs(lead) > 0.01) {
      tweenMomentum.value = clampNum((1.25 * lead) / (activeIndex - progress.value), 0, 1);
    }
    tweenActive.value = 1;
    setFrameActive(true);
  }, [activeIndex, config.duration, isDragging, progress, progressValue, reducedMotion, setFrameActive, target, tweenActive, tweenFrom, tweenLengthMs, tweenMomentum, tweenStartMs, tweenTo, velocity]);

  const panGesture = useMemo(() => {
    const w = Math.max(1, layout.width);
    const h = Math.max(1, layout.height);

    return Gesture.Pan()
      .enabled(enabled && !hasLock)
      .activeOffsetX([-24, 24])
      .failOffsetY([-12, 12])
      .onStart((e) => {
        'worklet';
        isDragging.value = 1;
        tweenActive.value = 0;
        dragOrigin.value = progress.value;
        target.value = progress.value;
        velocity.value = 0;
        dragSpeed.value = 0;
        lastDragTime.value = Date.now();
        crossedThreshold.value = 0;
        pointerY.value = clampNum(e.y / h, 0.08, 0.92);
        runOnJS(setFrameActive)(true);
        runOnJS(notifyDragActive)(true);
      })
      .onUpdate((e) => {
        'worklet';
        const now = Date.now();
        const dir = isArabic ? 1 : -1;
        const delta = (e.translationX * dir * config.dragSensitivity) / w;
        const nextTarget = clampNum(dragOrigin.value + delta, 0, 1);
        const dtMs = Math.max(8, now - lastDragTime.value);
        const instSpeed = ((nextTarget - target.value) * 1000) / dtMs;
        dragSpeed.value = 0.4 * dragSpeed.value + 0.6 * instSpeed;
        lastDragTime.value = now;
        target.value = nextTarget;
        pointerY.value = clampNum(e.y / h, 0.08, 0.92);

        const moved = Math.abs(nextTarget - dragOrigin.value);
        if (crossedThreshold.value === 0 && moved > 0.15) {
          crossedThreshold.value = 1;
          runOnJS(fireHapticTick)();
        } else if (crossedThreshold.value === 1 && moved <= 0.11) {
          crossedThreshold.value = 0;
        }
      })
      .onEnd((e) => {
        'worklet';
        const delta = target.value - dragOrigin.value;
        const dir = isArabic ? 1 : -1;
        const flickVel = (e.velocityX * dir) / w;
        const flick = Math.abs(flickVel) > 0.55 && Math.abs(delta) > 0.025;
        const advance = Math.abs(delta) > 0.15 || flick;
        const originPage = Math.round(dragOrigin.value) as 0 | 1;
        const nextPage: 0 | 1 = advance
          ? delta > 0 || (flick && flickVel > 0)
            ? 1
            : 0
          : originPage;
        isDragging.value = 0;
        runOnJS(notifyDragActive)(false);
        startTween(nextPage, true);
        if (tweenActive.value === 1) {
          runOnJS(setFrameActive)(true);
        }
        if (nextPage !== originPage) {
          runOnJS(fireHapticLight)();
          runOnJS(notifyIndex)(nextPage);
        }
      })
      .onFinalize(() => {
        'worklet';
        if (isDragging.value === 1) {
          isDragging.value = 0;
          runOnJS(notifyDragActive)(false);
          startTween(Math.round(target.value) as 0 | 1, true);
          if (tweenActive.value === 1) {
            runOnJS(setFrameActive)(true);
          }
        }
      });
  }, [
    config.dragSensitivity,
    crossedThreshold,
    dragOrigin,
    dragSpeed,
    enabled,
    fireHapticLight,
    fireHapticTick,
    setFrameActive,
    hasLock,
    isArabic,
    isDragging,
    lastDragTime,
    layout.height,
    layout.width,
    notifyDragActive,
    notifyIndex,
    pointerY,
    progress,
    startTween,
    target,
    tweenActive,
    velocity,
  ]);

  const firstPageStyle = useAnimatedStyle(() => {
    const p = clampNum(progress.value, 0, 1);
    const amount = smoothstep(0, 0.18, Math.min(p, 1 - p));
    const dir = isArabic ? 1 : -1;
    // Stay strictly edge-to-edge (scale >= 1.0, zero skew) so no black gaps ever appear.
    const parallaxX = dir * p * layout.width * config.parallaxFactor;
    const scale = reducedMotion ? 1 : 1 + amount * 0.018;
    return {
      transform: [{ translateX: parallaxX }, { scale }],
      opacity: p >= 0.999 ? 0 : 1,
    };
  });

  const firstVeilStyle = useAnimatedStyle(() => {
    const p = clampNum(progress.value, 0, 1);
    return {
      opacity: reducedMotion ? 0 : p * 0.9,
    };
  });

  const secondCurtainStyle = useAnimatedStyle(() => {
    const p = clampNum(progress.value, 0, 1);
    const w = layout.width;
    const edgeNorm = clampNum(1.125 - 1.25 * p, 0, 1);
    const shiftX = isArabic ? -(1 - edgeNorm) * w : edgeNorm * w;
    return {
      transform: [{ translateX: shiftX }],
      opacity: p <= 0.001 ? 0 : 1,
    };
  });

  const secondInnerStyle = useAnimatedStyle(() => {
    const p = clampNum(progress.value, 0, 1);
    const w = layout.width;
    const edgeNorm = clampNum(1.125 - 1.25 * p, 0, 1);
    const counterShift = isArabic ? (1 - edgeNorm) * w : -edgeNorm * w;
    // Gentle zoom-in settle from 1.028 -> 1.0 keeps all 4 screen edges 100% full-bleed.
    const settleScale = reducedMotion ? 1 : 1 + (1 - p) * 0.028;
    return {
      transform: [{ translateX: counterShift }, { scale: settleScale }],
    };
  });

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setLayout({ width, height });
    }
  }, []);

  return (
    <LiquidPageLockContext.Provider value={lockCtxValue}>
      <GestureDetector gesture={panGesture}>
        <View style={[styles.root, { backgroundColor }]} onLayout={handleLayout}>
          <Animated.View
            style={[styles.page, { backgroundColor }, firstPageStyle]}
            pointerEvents={activeIndex === 0 && !isDraggingPage ? 'auto' : 'none'}
          >
            {firstPage}
            <Animated.View
              pointerEvents="none"
              style={[styles.veil, { backgroundColor: veilColor }, firstVeilStyle]}
            />
          </Animated.View>

          <Animated.View
            style={[styles.curtain, secondCurtainStyle]}
            pointerEvents={activeIndex === 1 && !isDraggingPage ? 'auto' : 'none'}
          >
            <Animated.View style={[styles.page, secondInnerStyle]}>
              {secondPage}
            </Animated.View>
          </Animated.View>

          {!reducedMotion && (
            <LiquidEdgeOverlay
              width={layout.width}
              height={layout.height}
              progress={progress}
              velocity={velocity}
              pointerY={pointerY}
              config={config}
              rtl={isArabic}
              edgeColorA={edgeColorA}
              edgeColorB={edgeColorB}
              sheenColor={sheenColor}
            />
          )}
        </View>
      </GestureDetector>
    </LiquidPageLockContext.Provider>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  page: {
    ...StyleSheet.absoluteFill,
  },
  curtain: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  veil: {
    ...StyleSheet.absoluteFill,
  },
});
