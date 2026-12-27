import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  LayoutChangeEvent,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LiquidEdgeOverlay } from './LiquidEdgeOverlay';
import { useLiquidPageLock } from './LiquidTabPager';
import {
  LIQUID_VARIANTS,
  atLoopIndex,
  clampNum,
  liquidSpringStep,
  momentumReleaseEase,
  smoothstep,
  type LiquidVariantName,
} from './liquidDragMath';

export interface LiquidDragItem {
  id?: string;
  title?: string;
  subtitle?: string;
  image?: any;
  background?: string;
  color?: string;
  imageScale?: number;
  alt?: string;
}

export interface LiquidDragProps<T extends LiquidDragItem = LiquidDragItem> {
  items: T[];
  renderSlide?: (item: T, index: number, isActive: boolean) => React.ReactNode;
  initialIndex?: number;
  activeIndex?: number;
  onIndexChange?: (index: number) => void;
  variant?: LiquidVariantName;
  draggable?: boolean;
  rotateImages?: boolean;
  showArrows?: boolean;
  showDots?: boolean;
  loop?: boolean;
  rtl?: boolean;
  duration?: number;
  dragSensitivity?: number;
  distortion?: number;
  dispersion?: number;
  shine?: number;
  edgeColorA?: string;
  edgeColorB?: string;
  sheenColor?: string;
  dotColor?: string;
  dotActiveColor?: string;
  height?: number;
  lockPageId?: string;
  onDragStateChange?: (dragging: boolean) => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function LiquidDrag<T extends LiquidDragItem = LiquidDragItem>({
  items,
  renderSlide,
  initialIndex = 0,
  activeIndex: controlledIndex,
  onIndexChange,
  variant = 'carousel',
  draggable = true,
  rotateImages,
  showArrows = false,
  showDots = true,
  loop = false,
  rtl = false,
  duration,
  dragSensitivity,
  distortion,
  dispersion,
  shine,
  edgeColorA,
  edgeColorB,
  sheenColor,
  dotColor = 'rgba(255,255,255,0.28)',
  dotActiveColor = '#DBD4FD',
  height,
  lockPageId = 'liquid-drag-carousel',
  onDragStateChange,
  style,
  accessibilityLabel = 'Liquid carousel',
}: LiquidDragProps<T>) {
  const count = items.length;
  const config = LIQUID_VARIANTS[variant];
  const reducedMotion = useReducedMotion();
  const lockPage = useLiquidPageLock(lockPageId);

  const effDuration = duration ?? config.duration;
  const effSens = dragSensitivity ?? config.dragSensitivity;
  const effDist = distortion ?? config.distortion;
  const effDisp = dispersion ?? config.dispersion;
  const effShine = shine ?? config.shine;
  const effRotate = rotateImages ?? config.rotateContent;

  const safeStart = clampNum(Math.round(controlledIndex ?? initialIndex), 0, Math.max(0, count - 1));
  const [selectedIndex, setSelectedIndex] = useState(safeStart);
  const [layout, setLayout] = useState({ width: 0, height: height ?? 0 });

  const position = useSharedValue(safeStart);
  const target = useSharedValue(safeStart);
  const velocity = useSharedValue(0);
  const pointerY = useSharedValue(0.5);
  const isDragging = useSharedValue(0);
  const tweenActive = useSharedValue(0);
  const tweenFrom = useSharedValue(safeStart);
  const tweenTo = useSharedValue(safeStart);
  const tweenStartMs = useSharedValue(0);
  const tweenLengthMs = useSharedValue(0);
  const tweenMomentum = useSharedValue(-1);
  const dragOrigin = useSharedValue(safeStart);
  const dragSpeed = useSharedValue(0);
  const lastDragTime = useSharedValue(0);
  const crossedThreshold = useSharedValue(0);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const notifyIndex = useCallback(
    (next: number) => {
      if (!mountedRef.current) return;
      setSelectedIndex(next);
      onIndexChange?.(next);
    },
    [onIndexChange]
  );

  const setDraggingState = useCallback(
    (active: boolean) => {
      lockPage(active);
      onDragStateChange?.(active);
    },
    [lockPage, onDragStateChange]
  );

  const fireTick = useCallback(() => {
    Haptics.selectionAsync();
  }, []);

  const fireCommit = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, []);

  const triggerTween = useCallback(
    (toRaw: number, release: boolean) => {
      'worklet';
      const lead = target.value - position.value;
      const clampedTo = loop ? toRaw : atLoopIndex(toRaw, count, false);
      target.value = clampedTo;
      const dist = Math.min(1, Math.abs(clampedTo - position.value));
      if (reducedMotion || dist < 0.002) {
        position.value = clampedTo;
        velocity.value = 0;
        tweenActive.value = 0;
        return;
      }
      const lengthMs = Math.max(0.18, effDuration) * (release ? 720 : 880 * Math.sqrt(dist));
      tweenFrom.value = position.value;
      tweenTo.value = clampedTo;
      tweenStartMs.value = Date.now();
      tweenLengthMs.value = lengthMs;
      tweenMomentum.value =
        release && dist > 0 ? clampNum((1.38 * lead) / (clampedTo - position.value), 0, 1) : -1;
      tweenActive.value = 1;
    },
    [count, effDuration, loop, position, reducedMotion, target, tweenActive, tweenFrom, tweenLengthMs, tweenMomentum, tweenStartMs, tweenTo, velocity]
  );

  const frameCallbackRef = useRef<{ setActive: (active: boolean) => void } | null>(null);
  const setFrameActive = useCallback((active: boolean) => {
    frameCallbackRef.current?.setActive(active);
  }, []);

  const frameCallback = useFrameCallback((frameInfo) => {
    'worklet';
    const dt = clampNum((frameInfo.timeSincePreviousFrame ?? 16.6) / 1000, 0.001, 0.05);
    const before = position.value;
    if (isDragging.value === 1 && !reducedMotion) {
      const stepped = liquidSpringStep(position.value, velocity.value, target.value, dt, 20);
      position.value = stepped.position;
      velocity.value = stepped.velocity;
    } else if (tweenActive.value === 1) {
      const elapsed = Date.now() - tweenStartMs.value;
      const t = tweenLengthMs.value <= 0 ? 1 : clampNum(elapsed / tweenLengthMs.value, 0, 1);
      const ease = momentumReleaseEase(t, tweenMomentum.value >= 0 ? tweenMomentum.value : null);
      position.value = tweenFrom.value + (tweenTo.value - tweenFrom.value) * ease;
      const rawVel = (position.value - before) / dt;
      velocity.value += (rawVel - velocity.value) * (1 - Math.exp(-dt / 0.035));
      if (t >= 1) {
        const normalized = atLoopIndex(Math.round(tweenTo.value), count, loop);
        position.value = normalized;
        target.value = normalized;
        velocity.value = 0;
        tweenActive.value = 0;
        runOnJS(setFrameActive)(false);
      }
    } else {
      runOnJS(setFrameActive)(false);
    }
  }, false);
  frameCallbackRef.current = frameCallback;

  const go = useCallback(
    (step: number) => {
      if (count < 2 || isDragging.value === 1) return;
      pointerY.value = 0.5;
      const base = tweenActive.value === 1 ? tweenTo.value : selectedIndex;
      const nextRaw = base + step;
      if (!loop && atLoopIndex(nextRaw, count, false) !== nextRaw) return;
      const nextIdx = atLoopIndex(nextRaw, count, loop);
      Haptics.selectionAsync();
      triggerTween(nextRaw, false);
      setFrameActive(true);
      notifyIndex(nextIdx);
    },
    [count, isDragging, loop, notifyIndex, pointerY, selectedIndex, setFrameActive, triggerTween, tweenActive, tweenTo]
  );

  useEffect(() => {
    if (controlledIndex === undefined || count === 0) return;
    const next = clampNum(Math.round(controlledIndex), 0, count - 1);
    if (next !== selectedIndex && isDragging.value === 0) {
      setSelectedIndex(next);
      triggerTween(next, false);
      setFrameActive(true);
    }
  }, [controlledIndex, count, isDragging, selectedIndex, setFrameActive, triggerTween]);

  const panGesture = useMemo(() => {
    const w = Math.max(1, layout.width);
    const h = Math.max(1, layout.height || 160);

    return Gesture.Pan()
      .enabled(draggable && count > 1)
      .activeOffsetX([-14, 14])
      .failOffsetY([-10, 10])
      .onStart((e) => {
        'worklet';
        isDragging.value = 1;
        tweenActive.value = 0;
        dragOrigin.value = position.value;
        target.value = position.value;
        velocity.value = 0;
        dragSpeed.value = 0;
        lastDragTime.value = Date.now();
        crossedThreshold.value = 0;
        pointerY.value = clampNum(e.y / h, 0.08, 0.92);
        runOnJS(setFrameActive)(true);
        runOnJS(setDraggingState)(true);
      })
      .onUpdate((e) => {
        'worklet';
        const now = Date.now();
        const dir = rtl ? 1 : -1;
        const delta = (e.translationX * dir * effSens) / w;
        const bounded = clampNum(
          dragOrigin.value + delta,
          Math.ceil(dragOrigin.value) - 1,
          Math.floor(dragOrigin.value) + 1
        );
        const nextVal = loop ? bounded : clampNum(bounded, 0, count - 1);
        const dtMs = Math.max(8, now - lastDragTime.value);
        const instSpeed = ((nextVal - target.value) * 1000) / dtMs;
        dragSpeed.value = 0.4 * dragSpeed.value + 0.6 * instSpeed;
        lastDragTime.value = now;
        target.value = nextVal;
        pointerY.value = clampNum(e.y / h, 0.08, 0.92);

        const moved = Math.abs(nextVal - dragOrigin.value);
        if (crossedThreshold.value === 0 && moved > 0.15) {
          crossedThreshold.value = 1;
          runOnJS(fireTick)();
        } else if (crossedThreshold.value === 1 && moved <= 0.11) {
          crossedThreshold.value = 0;
        }
      })
      .onEnd((e) => {
        'worklet';
        const delta = target.value - dragOrigin.value;
        const dir = rtl ? 1 : -1;
        const flickVel = (e.velocityX * dir) / w;
        const flick = Math.abs(flickVel) > 0.55 && Math.abs(delta) > 0.025;
        const advance = Math.abs(delta) > 0.15 || flick;
        const toRaw = advance
          ? delta > 0
            ? Math.floor(dragOrigin.value) + 1
            : Math.ceil(dragOrigin.value) - 1
          : Math.round(dragOrigin.value);
        const finalRaw = loop ? toRaw : atLoopIndex(toRaw, count, false);
        const finalIdx = atLoopIndex(finalRaw, count, loop);
        isDragging.value = 0;
        runOnJS(setDraggingState)(false);
        triggerTween(finalRaw, true);
        if (tweenActive.value === 1) {
          runOnJS(setFrameActive)(true);
        }
        if (finalIdx !== selectedIndex) {
          runOnJS(fireCommit)();
        }
        runOnJS(notifyIndex)(finalIdx);
      })
      .onFinalize(() => {
        'worklet';
        if (isDragging.value === 1) {
          isDragging.value = 0;
          runOnJS(setDraggingState)(false);
          const snapped = Math.round(target.value);
          triggerTween(snapped, true);
          if (tweenActive.value === 1) {
            runOnJS(setFrameActive)(true);
          }
        }
      });
  }, [
    count,
    crossedThreshold,
    dragOrigin,
    dragSpeed,
    draggable,
    effSens,
    fireCommit,
    fireTick,
    setFrameActive,
    isDragging,
    lastDragTime,
    layout.height,
    layout.width,
    loop,
    notifyIndex,
    pointerY,
    position,
    rtl,
    selectedIndex,
    setDraggingState,
    target,
    triggerTween,
    tweenActive,
    velocity,
  ]);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height: h } = e.nativeEvent.layout;
    if (width > 0) {
      setLayout((prev) => ({
        width,
        height: h > 0 ? h : prev.height,
      }));
    }
  }, []);

  if (!count) return null;

  const baseIdx = clampNum(selectedIndex, 0, count - 1);
  const nextIdx = atLoopIndex(baseIdx + 1, count, loop);
  const prevIdx = atLoopIndex(baseIdx - 1, count, loop);

  return (
    <View style={[styles.carouselOuter, style]}>
      <GestureDetector gesture={panGesture}>
        <View
          accessibilityRole="adjustable"
          accessibilityLabel={accessibilityLabel}
          onLayout={handleLayout}
          style={[styles.stage, height ? { height } : null]}
        >
          {layout.width > 0 ? (
            <LiquidSlideLayer
              width={layout.width}
              items={items}
              count={count}
              loop={loop}
              rtl={rtl}
              position={position}
              velocity={velocity}
              config={config}
              rotateContent={effRotate}
              reducedMotion={Boolean(reducedMotion)}
              renderSlide={renderSlide}
              activeIndices={[prevIdx, baseIdx, nextIdx]}
              currentIndex={selectedIndex}
            />
          ) : (
            <View style={styles.initialSlide}>
              {renderSlide
                ? renderSlide(items[baseIdx], baseIdx, true)
                : <DefaultLiquidSlide item={items[baseIdx]} />}
            </View>
          )}

          {!reducedMotion && count > 1 && layout.width > 0 && layout.height > 0 && (
            <LiquidEdgeOverlay
              width={layout.width}
              height={layout.height}
              progress={position}
              velocity={velocity}
              pointerY={pointerY}
              config={config}
              rtl={rtl}
              distortion={effDist}
              dispersion={effDisp}
              shine={effShine}
              edgeColorA={edgeColorA}
              edgeColorB={edgeColorB}
              sheenColor={sheenColor}
            />
          )}

          {showArrows && count > 1 && (
            <>
              <TouchableOpacity
                activeOpacity={0.8}
                disabled={!loop && selectedIndex === 0}
                onPress={() => go(-1)}
                style={[styles.arrowBtn, rtl ? styles.arrowRight : styles.arrowLeft]}
                accessibilityLabel="Previous"
              >
                <Ionicons
                  name={rtl ? 'chevron-forward' : 'chevron-back'}
                  size={16}
                  color="#1E1B35"
                />
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.8}
                disabled={!loop && selectedIndex === count - 1}
                onPress={() => go(1)}
                style={[styles.arrowBtn, rtl ? styles.arrowLeft : styles.arrowRight]}
                accessibilityLabel="Next"
              >
                <Ionicons
                  name={rtl ? 'chevron-back' : 'chevron-forward'}
                  size={16}
                  color="#1E1B35"
                />
              </TouchableOpacity>
            </>
          )}
        </View>
      </GestureDetector>

      {showDots && count > 1 && (
        <View style={[styles.dotsRow, rtl && styles.rowRtl]}>
          {items.map((_, i) => {
            const active = i === selectedIndex;
            return (
              <TouchableOpacity
                key={i}
                hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                onPress={() => {
                  if (i === selectedIndex) return;
                  Haptics.selectionAsync();
                  triggerTween(i, false);
                  notifyIndex(i);
                }}
              >
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: active ? dotActiveColor : dotColor,
                      width: active ? 18 : 6,
                    },
                  ]}
                />
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

function DefaultLiquidSlide({ item }: { item: LiquidDragItem }) {
  return (
    <View style={[styles.defaultSlide, { backgroundColor: item.background || '#DBD4FD' }]}>
      {item.title ? (
        <Text style={[styles.defaultTitle, { color: item.color || '#23173D' }]} numberOfLines={1}>
          {item.title}
        </Text>
      ) : null}
      {item.image ? (
        <Image
          source={typeof item.image === 'string' ? { uri: item.image } : item.image}
          style={[
            styles.defaultImg,
            item.imageScale ? { transform: [{ scale: item.imageScale }] } : null,
          ]}
          resizeMode="contain"
        />
      ) : null}
    </View>
  );
}

interface LiquidSlideLayerProps<T extends LiquidDragItem> {
  width: number;
  items: T[];
  count: number;
  loop: boolean;
  rtl: boolean;
  position: { value: number };
  velocity: { value: number };
  config: (typeof LIQUID_VARIANTS)[LiquidVariantName];
  rotateContent: boolean;
  reducedMotion: boolean;
  renderSlide?: (item: T, index: number, isActive: boolean) => React.ReactNode;
  activeIndices: number[];
  currentIndex: number;
}

function LiquidSlideLayer<T extends LiquidDragItem>({
  width,
  items,
  count,
  loop,
  rtl,
  position,
  velocity,
  config,
  rotateContent,
  reducedMotion,
  renderSlide,
  activeIndices,
  currentIndex,
}: LiquidSlideLayerProps<T>) {
  const uniqueIndices = Array.from(new Set(activeIndices)).filter((i) => i >= 0 && i < count);

  return (
    <View style={styles.slidesTrack}>
      {uniqueIndices.map((idx) => (
        <LiquidSlideItem
          key={`slide-${idx}`}
          index={idx}
          width={width}
          count={count}
          loop={loop}
          rtl={rtl}
          position={position}
          velocity={velocity}
          config={config}
          rotateContent={rotateContent}
          reducedMotion={reducedMotion}
          isActive={idx === currentIndex}
        >
          {renderSlide ? renderSlide(items[idx], idx, idx === currentIndex) : <DefaultLiquidSlide item={items[idx]} />}
        </LiquidSlideItem>
      ))}
    </View>
  );
}

function LiquidSlideItem({
  index,
  width,
  count,
  loop,
  rtl,
  position,
  velocity,
  config,
  rotateContent,
  reducedMotion,
  isActive,
  children,
}: {
  index: number;
  width: number;
  count: number;
  loop: boolean;
  rtl: boolean;
  position: { value: number };
  velocity: { value: number };
  config: (typeof LIQUID_VARIANTS)[LiquidVariantName];
  rotateContent: boolean;
  reducedMotion: boolean;
  isActive: boolean;
  children: React.ReactNode;
}) {
  const animStyle = useAnimatedStyle(() => {
    let diff = index - position.value;
    if (loop && count > 1) {
      while (diff > count / 2) diff -= count;
      while (diff < -count / 2) diff += count;
    }
    const absDiff = Math.abs(diff);
    const amount = smoothstep(0, 0.25, Math.min(absDiff, 1));
    const speed = clampNum(velocity.value, -3, 3);
    const dir = rtl ? -1 : 1;
    const tx = diff * width * dir * (1 - (reducedMotion ? 0 : 0.08 * config.parallaxFactor));
    const scale = reducedMotion ? 1 : 1 - amount * config.scaleDip * 1.4;
    const rot = reducedMotion || !rotateContent ? 0 : -diff * dir * 4.2 * config.distortion;
    const skew = reducedMotion ? 0 : speed * config.skewFactor * 0.65 * amount * dir;
    const opacity = absDiff > 1.25 ? 0 : 1 - smoothstep(0.65, 1.15, absDiff) * 0.25;

    return {
      opacity,
      zIndex: absDiff < 0.5 ? 2 : 1,
      transform: [
        { translateX: tx },
        { scale },
        { rotate: `${clampNum(rot, -7, 7)}deg` },
        { skewX: `${clampNum(skew, -5, 5)}deg` },
      ],
    };
  });

  return (
    <Animated.View
      style={[styles.slideSlot, animStyle]}
      pointerEvents={isActive ? 'auto' : 'none'}
    >
      {children}
    </Animated.View>
  );
}

export interface LiquidModeOption<K extends string = string> {
  key: K;
  label: string;
  icon?: any;
  activeColor?: string;
  activeTextColor?: string;
}

interface LiquidModePillProps<K extends string = string> {
  options: Array<LiquidModeOption<K>>;
  value: K;
  onChange: (next: K) => void;
  rtl?: boolean;
  width?: number;
  height?: number;
  shellBg: string;
  shellBorder: string;
  thumbBg: string;
  activeTextColor: string;
  idleTextColor: string;
  variant?: 'pill' | 'ripple';
  fontSize?: number;
  lockPageId?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Draggable & tappable segmented toggle with LiquidDrag droplet stretch,
 * chromatic rim dispersion, and velocity-reactive specular gleam.
 */
export function LiquidModePill<K extends string = string>({
  options,
  value,
  onChange,
  rtl = false,
  width,
  height = 34,
  shellBg,
  shellBorder,
  thumbBg,
  activeTextColor,
  idleTextColor,
  variant = 'pill',
  fontSize = 12,
  lockPageId = 'liquid-mode-pill',
  style,
}: LiquidModePillProps<K>) {
  const count = options.length;
  const pad = 3;
  const config = LIQUID_VARIANTS[variant];
  const reducedMotion = useReducedMotion();
  const lockPage = useLiquidPageLock(lockPageId);

  const [measuredWidth, setMeasuredWidth] = useState(width ?? 0);
  const currentIdx = Math.max(0, options.findIndex((o) => o.key === value));
  const segWidth = measuredWidth > 0 && count > 0 ? (measuredWidth - pad * 2) / count : 0;

  const progress = useSharedValue(currentIdx);
  const velocity = useSharedValue(0);
  const dragOrigin = useSharedValue(currentIdx);
  const isDragging = useSharedValue(0);

  useEffect(() => {
    if (isDragging.value === 1) return;
    if (reducedMotion) {
      progress.value = withTiming(currentIdx, { duration: 120 });
      velocity.value = 0;
      return;
    }
    const delta = currentIdx - progress.value;
    velocity.value = clampNum(delta * 1.6, -2.2, 2.2);
    progress.value = withTiming(currentIdx, { duration: Math.round(config.duration * 760) });
    const timer = setTimeout(() => {
      velocity.value = withTiming(0, { duration: 180 });
    }, 120);
    return () => clearTimeout(timer);
  }, [config.duration, currentIdx, isDragging, progress, reducedMotion, velocity]);

  const commitOption = useCallback(
    (idx: number) => {
      const opt = options[clampNum(idx, 0, count - 1)];
      if (!opt || opt.key === value) return;
      Haptics.selectionAsync();
      onChange(opt.key);
    },
    [count, onChange, options, value]
  );

  const panGesture = useMemo(() => {
    const safeSeg = Math.max(1, segWidth);
    return Gesture.Pan()
      .enabled(count > 1 && segWidth > 0)
      .activeOffsetX([-6, 6])
      .onStart(() => {
        'worklet';
        isDragging.value = 1;
        dragOrigin.value = progress.value;
        runOnJS(lockPage)(true);
      })
      .onUpdate((e) => {
        'worklet';
        const dir = rtl ? -1 : 1;
        const delta = (e.translationX * dir) / safeSeg;
        const next = clampNum(dragOrigin.value + delta, 0, count - 1);
        velocity.value = clampNum((e.velocityX * dir) / (safeSeg * 6), -2.5, 2.5);
        progress.value = next;
      })
      .onEnd((e) => {
        'worklet';
        const dir = rtl ? -1 : 1;
        const flickBias = clampNum((e.velocityX * dir) / 1400, -0.45, 0.45);
        const snapped = Math.round(clampNum(progress.value + flickBias, 0, count - 1));
        isDragging.value = 0;
        runOnJS(lockPage)(false);
        progress.value = withTiming(snapped, { duration: Math.round(config.duration * 680) });
        velocity.value = withTiming(0, { duration: 220 });
        runOnJS(commitOption)(snapped);
      })
      .onFinalize(() => {
        'worklet';
        if (isDragging.value === 1) {
          isDragging.value = 0;
          runOnJS(lockPage)(false);
          velocity.value = withTiming(0, { duration: 180 });
        }
      });
  }, [commitOption, config.duration, count, dragOrigin, isDragging, lockPage, progress, rtl, segWidth, velocity]);

  const thumbStyle = useAnimatedStyle(() => {
    const dir = rtl ? -1 : 1;
    const x = progress.value * segWidth * dir;
    const speedAbs = Math.abs(velocity.value);
    const stretch = reducedMotion ? 1 : 1 + Math.min(0.16, speedAbs * 0.08 * config.distortion);
    const squash = reducedMotion ? 1 : 1 - Math.min(0.12, speedAbs * 0.06 * config.distortion);
    return {
      transform: [
        { translateX: x },
        { scaleX: stretch },
        { scaleY: squash },
      ],
    };
  });

  const rimCyanStyle = useAnimatedStyle(() => {
    const speed = velocity.value;
    const mag = Math.min(1, Math.abs(speed) * 0.7);
    return {
      opacity: reducedMotion ? 0 : mag * 0.55 * config.dispersion,
      transform: [{ translateX: -clampNum(speed, -2, 2) * 2.4 }],
    };
  });

  const rimVioletStyle = useAnimatedStyle(() => {
    const speed = velocity.value;
    const mag = Math.min(1, Math.abs(speed) * 0.7);
    return {
      opacity: reducedMotion ? 0 : mag * 0.55 * config.dispersion,
      transform: [{ translateX: clampNum(speed, -2, 2) * 2.4 }],
    };
  });

  const sheenStyle = useAnimatedStyle(() => {
    const speed = velocity.value;
    const mag = Math.min(1, Math.abs(speed) * 0.75);
    return {
      opacity: reducedMotion ? 0 : mag * 0.42 * config.shine,
      transform: [{ translateX: clampNum(speed, -2, 2) * 8 }],
    };
  });

  const activeOpt = options[currentIdx];
  const currentThumbColor = activeOpt?.activeColor || thumbBg;

  return (
    <GestureDetector gesture={panGesture}>
      <View
        onLayout={(e) => {
          if (!width) setMeasuredWidth(e.nativeEvent.layout.width);
        }}
        style={[
          styles.pillShell,
          width ? { width } : null,
          {
            height,
            padding: pad,
            backgroundColor: shellBg,
            borderColor: shellBorder,
            flexDirection: rtl ? 'row-reverse' : 'row',
          },
          style,
        ]}
      >
        {segWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pillThumbWrap,
              {
                top: pad,
                bottom: pad,
                width: segWidth,
                ...(rtl ? { right: pad } : { left: pad }),
              },
              thumbStyle,
            ]}
          >
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                styles.pillThumbLayer,
                { backgroundColor: config.accentA },
                rimCyanStyle,
              ]}
            />
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                styles.pillThumbLayer,
                { backgroundColor: config.accentB },
                rimVioletStyle,
              ]}
            />
            <View
              style={[
                StyleSheet.absoluteFill,
                styles.pillThumbLayer,
                { backgroundColor: currentThumbColor },
              ]}
            >
              <Animated.View
                style={[styles.pillSheen, sheenStyle]}
              />
            </View>
          </Animated.View>
        )}

        {options.map((opt) => {
          const isActive = opt.key === value;
          const labelColor = isActive
            ? opt.activeTextColor || activeTextColor
            : idleTextColor;
          return (
            <Pressable
              key={opt.key}
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
              onPress={() => {
                if (opt.key === value) return;
                Haptics.selectionAsync();
                onChange(opt.key);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              style={styles.pillSegment}
            >
              {opt.icon ? (
                <Ionicons name={opt.icon} size={Math.max(11, fontSize)} color={labelColor} />
              ) : null}
              <Text
                numberOfLines={1}
                style={[
                  styles.pillLabel,
                  {
                    fontSize,
                    color: labelColor,
                    fontWeight: isActive ? '700' : '600',
                  },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </GestureDetector>
  );
}

interface LiquidSheenPressableProps {
  children: React.ReactNode;
  onPress?: () => void;
  variant?: 'droplet' | 'silk';
  sheenColor?: string;
  borderRadius?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Tactile pressable wrapper that runs a subtle liquid sheen highlight sweep
 * and gentle droplet squash when pressed.
 */
export const LiquidSheenPressable: React.FC<LiquidSheenPressableProps> = ({
  children,
  onPress,
  variant = 'droplet',
  sheenColor = 'rgba(255,255,255,0.28)',
  borderRadius = 16,
  accessibilityLabel,
  style,
}) => {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const sheenX = useSharedValue(-1);

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const sheenStyle = useAnimatedStyle(() => ({
    opacity: sheenX.value > -0.95 && sheenX.value < 1.25 ? 1 : 0,
    transform: [{ translateX: sheenX.value * 140 }, { skewX: '-18deg' }],
  }));

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      onPressIn={() => {
        if (reducedMotion) return;
        scale.value = withTiming(variant === 'droplet' ? 0.94 : 0.975, { duration: 110 });
        sheenX.value = -1;
        sheenX.value = withTiming(1.3, { duration: variant === 'droplet' ? 380 : 520 });
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        scale.value = withTiming(1, { duration: 180 });
      }}
      onPress={onPress}
      style={[styles.sheenOuter, style]}
    >
      <Animated.View style={[styles.sheenInner, pressStyle]}>
        {children}
        {!reducedMotion && (
          <View pointerEvents="none" style={[styles.sheenClip, { borderRadius }]}>
            <Animated.View
              style={[
                styles.sheenStreak,
                { backgroundColor: sheenColor },
                sheenStyle,
              ]}
            />
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
};

interface LiquidSwipePanelProps {
  activeKey: string;
  order: string[];
  variant?: LiquidVariantName;
  rtl?: boolean;
  onSwipeIndex?: (nextKey: string) => void;
  lockPageId?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Wraps any swappable panel (such as River <-> 24h Grid or Specialist Bot Panels)
 * with a liquid wipe edge + chromatic sheen when the key changes or user swipes.
 */
export const LiquidSwipePanel: React.FC<LiquidSwipePanelProps> = ({
  activeKey,
  order,
  variant = 'ripple',
  rtl = false,
  onSwipeIndex,
  lockPageId = 'liquid-swipe-panel',
  children,
  style,
}) => {
  const config = LIQUID_VARIANTS[variant];
  const reducedMotion = useReducedMotion();
  const lockPage = useLiquidPageLock(lockPageId);

  const [size, setSize] = useState({ width: 0, height: 0 });
  const prevKeyRef = useRef(activeKey);
  const prevIdxRef = useRef(Math.max(0, order.indexOf(activeKey)));
  const progress = useSharedValue(0);
  const velocity = useSharedValue(0);
  const pointerY = useSharedValue(0.5);
  const slideX = useSharedValue(0);

  useEffect(() => {
    if (activeKey === prevKeyRef.current) return;
    prevKeyRef.current = activeKey;
    const nextIdx = order.indexOf(activeKey);
    const prevIdx = prevIdxRef.current;
    const forward = nextIdx >= 0 && prevIdx >= 0 && nextIdx !== prevIdx ? nextIdx > prevIdx : true;
    prevIdxRef.current = Math.max(0, nextIdx);
    if (reducedMotion) return;

    const dir = rtl ? -1 : 1;
    progress.value = forward ? 0.01 : 0.99;
    velocity.value = forward ? 1.85 * dir : -1.85 * dir;
    slideX.value = forward ? 18 * dir : -18 * dir;
    progress.value = withTiming(forward ? 1 : 0, {
      duration: Math.round(config.duration * 900),
    });
    slideX.value = withTiming(0, { duration: Math.round(config.duration * 760) });
    const t = setTimeout(() => {
      velocity.value = withTiming(0, { duration: 180 });
    }, 140);
    return () => clearTimeout(t);
  }, [activeKey, config.duration, order, progress, reducedMotion, rtl, slideX, velocity]);

  const currentIdx = Math.max(0, order.indexOf(activeKey));

  const switchTo = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= order.length || idx === currentIdx) return;
      Haptics.selectionAsync();
      onSwipeIndex?.(order[idx]);
    },
    [currentIdx, onSwipeIndex, order]
  );

  const panGesture = useMemo(() => {
    const enabled = Boolean(onSwipeIndex && order.length > 1);
    return Gesture.Pan()
      .enabled(enabled)
      .activeOffsetX([-22, 22])
      .failOffsetY([-12, 12])
      .onStart((e) => {
        'worklet';
        pointerY.value = clampNum(e.y / Math.max(1, size.height || 140), 0.1, 0.9);
        runOnJS(lockPage)(true);
      })
      .onUpdate((e) => {
        'worklet';
        slideX.value = clampNum(e.translationX * 0.18, -22, 22);
      })
      .onEnd((e) => {
        'worklet';
        runOnJS(lockPage)(false);
        slideX.value = withTiming(0, { duration: 220 });
        const dir = rtl ? 1 : -1;
        if (Math.abs(e.translationX) > 46 || Math.abs(e.velocityX) > 480) {
          const step = e.translationX * dir > 0 ? 1 : -1;
          runOnJS(switchTo)(currentIdx + step);
        }
      })
      .onFinalize(() => {
        'worklet';
        runOnJS(lockPage)(false);
        slideX.value = withTiming(0, { duration: 180 });
      });
  }, [currentIdx, lockPage, onSwipeIndex, order.length, pointerY, rtl, size.height, slideX, switchTo]);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: reducedMotion ? 0 : slideX.value }],
  }));

  return (
    <GestureDetector gesture={panGesture}>
      <View
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) {
            setSize({ width, height });
          }
        }}
        style={[styles.swipePanelRoot, style]}
      >
        <Animated.View style={contentStyle}>{children}</Animated.View>
        {!reducedMotion && size.width > 0 && size.height > 0 && (
          <LiquidEdgeOverlay
            width={size.width}
            height={size.height}
            progress={progress}
            velocity={velocity}
            pointerY={pointerY}
            config={config}
            rtl={rtl}
          />
        )}
      </View>
    </GestureDetector>
  );
};

const styles = StyleSheet.create({
  carouselOuter: {
    width: '100%',
    gap: 8,
  },
  stage: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  slidesTrack: {
    flex: 1,
    position: 'relative',
  },
  slideSlot: {
    ...StyleSheet.absoluteFill,
  },
  initialSlide: {
    flex: 1,
  },
  defaultSlide: {
    flex: 1,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 8,
  },
  defaultTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  defaultImg: {
    width: '72%',
    height: '62%',
  },
  arrowBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -17,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0E0F14',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 4,
    zIndex: 10,
  },
  arrowLeft: {
    left: 10,
  },
  arrowRight: {
    right: 10,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  pillShell: {
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  pillThumbWrap: {
    position: 'absolute',
    borderRadius: 999,
    overflow: 'visible',
  },
  pillThumbLayer: {
    borderRadius: 999,
    overflow: 'hidden',
  },
  pillSheen: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    width: '45%',
    left: '28%',
    backgroundColor: 'rgba(255,255,255,0.34)',
    transform: [{ skewX: '-18deg' }],
  },
  pillSegment: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    zIndex: 2,
    paddingHorizontal: 6,
  },
  pillLabel: {
    letterSpacing: 0.1,
  },
  sheenOuter: {
    position: 'relative',
  },
  sheenInner: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheenClip: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
    borderRadius: 16,
  },
  sheenStreak: {
    position: 'absolute',
    top: -20,
    bottom: -20,
    width: 34,
    left: '10%',
  },
  swipePanelRoot: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 16,
  },
});
