import React, { useEffect, useRef } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type { CrewBotKey } from './FreeCrewDock';
import { MONO_FONT, getSpongyPalette, type SpongyPalette } from './spongyTheme';
import { polarPoint, type WheelGeometry } from './spongyWheelGeometry';
import type { WheelChronSlot } from './spongyWheelSlots';

interface SpongyWheelChronProps {
  geometry: WheelGeometry;
  slots: WheelChronSlot[];
  targetIndex: number;
  spinNonce: number;
  dayReloadKey: string;
  activeBotFilter: CrewBotKey | null;
  isArabic: boolean;
  onFocusIndexChange: (index: number) => void;
  onPressSlot: (slot: WheelChronSlot, index: number) => void;
  onDragStart?: () => void;
}

const DRAG_PX_PER_SLOT = 52;
const SNAP_SPRING = { damping: 20, stiffness: 210, mass: 0.9 };

function accentColorForKey(key: WheelChronSlot['accentKey'], palette: SpongyPalette): string {
  switch (key) {
    case 'lime':
      return palette.lime;
    case 'cream':
      return palette.cream;
    case 'mint':
      return palette.mint;
    case 'rose':
      return palette.rose;
    case 'lavender':
      return palette.lavender;
    case 'accent':
      return palette.accent;
    case 'muted':
    default:
      return palette.inkMuted;
  }
}

function accentInkForKey(key: WheelChronSlot['accentKey'], palette: SpongyPalette): string {
  switch (key) {
    case 'lime':
      return palette.onLime;
    case 'cream':
      return palette.onCream;
    case 'mint':
      return palette.onMint;
    case 'rose':
      return palette.onRose;
    case 'lavender':
      return palette.onLavender;
    case 'accent':
      return palette.onAccent;
    case 'muted':
    default:
      return palette.ink;
  }
}

function computeEdgeAlpha(
  deg: number,
  minDeg: number,
  fadeLowDeg: number,
  fadeHighDeg: number,
  maxDeg: number
): number {
  'worklet';
  if (deg <= minDeg || deg >= maxDeg) return 0;
  let alpha = 1;
  if (deg < fadeLowDeg) {
    const span = Math.max(fadeLowDeg - minDeg, 1);
    alpha = (deg - minDeg) / span;
  } else if (deg > fadeHighDeg) {
    const span = Math.max(maxDeg - fadeHighDeg, 1);
    alpha = (maxDeg - deg) / span;
  }
  return Math.max(0, Math.min(1, alpha));
}

const SUB_TICK_FRACTIONS = [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875] as const;

interface CrownSubTickProps {
  index: number;
  fraction: number;
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  geometry: WheelGeometry;
  color: string;
  dimFactor: number;
}

const CrownSubTick: React.FC<CrownSubTickProps> = React.memo(
  ({ index, fraction, position, radialPulse, geometry, color, dimFactor }) => {
    const isMid = fraction === 0.5;
    const isQuarter = fraction === 0.25 || fraction === 0.75;
    const length = isMid ? 16 : isQuarter ? 12 : 9;
    const thickness = isMid ? 1.3 : 1.05;
    const baseOpacity = isMid ? 0.52 : isQuarter ? 0.36 : 0.26;
    const {
      cx,
      cy,
      rTicks,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      fadeStartLowDeg,
      fadeStartHighDeg,
      isArabic,
    } = geometry;

    const animStyle = useAnimatedStyle(() => {
      const d = index + fraction - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const p = polarPoint(cx, cy, rTicks - length / 2 + radialPulse.value, deg, isArabic);
      const rot = isArabic ? -deg : deg;
      return {
        opacity: edgeAlpha * baseOpacity * dimFactor,
        transform: [
          { translateX: p.x - length / 2 },
          { translateY: p.y - thickness / 2 },
          { rotate: `${rot}deg` },
        ],
      };
    });

    return (
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            top: 0,
            left: 0,
            width: length,
            height: thickness,
            borderRadius: 1,
            backgroundColor: color,
          },
          animStyle,
        ]}
      />
    );
  }
);

CrownSubTick.displayName = 'CrownSubTick';

interface CrownMajorTickProps {
  index: number;
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  geometry: WheelGeometry;
  color: string;
}

const CrownMajorTick: React.FC<CrownMajorTickProps> = React.memo(
  ({ index, position, radialPulse, geometry, color }) => {
    const {
      cx,
      cy,
      rTicks,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      fadeStartLowDeg,
      fadeStartHighDeg,
      isArabic,
    } = geometry;

    const animStyle = useAnimatedStyle(() => {
      const d = index - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const len = 20;
      const p = polarPoint(cx, cy, rTicks - len / 2 + radialPulse.value, deg, isArabic);
      const rot = isArabic ? -deg : deg;
      return {
        opacity: edgeAlpha * 0.42,
        transform: [
          { translateX: p.x - len / 2 },
          { translateY: p.y - 0.85 },
          { rotate: `${rot}deg` },
        ],
      };
    });

    return (
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            top: 0,
            left: 0,
            width: 20,
            height: 1.7,
            borderRadius: 1,
            backgroundColor: color,
          },
          animStyle,
        ]}
      />
    );
  }
);

CrownMajorTick.displayName = 'CrownMajorTick';

interface WheelSlotNodeProps {
  slot: WheelChronSlot;
  index: number;
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  geometry: WheelGeometry;
  palette: SpongyPalette;
  isDarkMode: boolean;
  isDimmed: boolean;
  isLast: boolean;
  onPress: () => void;
}

const WheelSlotNode: React.FC<WheelSlotNodeProps> = React.memo(
  ({
    slot,
    index,
    position,
    radialPulse,
    geometry,
    palette,
    isDarkMode,
    isDimmed,
    isLast,
    onPress,
  }) => {
    const {
      cx,
      cy,
      rTicks,
      rLabels,
      rTokens,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      fadeStartLowDeg,
      fadeStartHighDeg,
      isArabic,
    } = geometry;

    const accent = accentColorForKey(slot.accentKey, palette);
    const accentInk = accentInkForKey(slot.accentKey, palette);
    const dimFactor = isDimmed ? 0.2 : 1;
    const isMajorHighlight = slot.isNow || slot.kind === 'morning_gap' || slot.isFresh;

    const tickStyle = useAnimatedStyle(() => {
      const d = index - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const dist = Math.abs(d);
      const focusBoost = Math.max(0, 1 - dist * 1.35);
      const len = 20 + focusBoost * 4;
      const p = polarPoint(cx, cy, rTicks - len / 2 + radialPulse.value, deg, isArabic);
      const rot = isArabic ? -deg : deg;
      return {
        opacity: edgeAlpha * (0.42 + focusBoost * 0.58) * dimFactor,
        width: len,
        transform: [
          { translateX: p.x - len / 2 },
          { translateY: p.y - 1.1 },
          { rotate: `${rot}deg` },
        ],
      };
    });

    const labelStyle = useAnimatedStyle(() => {
      const d = index - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const dist = Math.abs(d);
      const focus = Math.max(0, 1 - dist * 0.48);
      const p = polarPoint(cx, cy, rLabels + radialPulse.value, deg, isArabic);
      const rot = isArabic ? -deg : deg;
      return {
        opacity: edgeAlpha * Math.max(0.14, focus) * dimFactor,
        transform: [
          { translateX: p.x - 26 },
          { translateY: p.y - 10 },
          { rotate: `${rot}deg` },
          { scale: 0.9 + Math.max(0, 1 - dist) * 0.14 },
        ],
      };
    });

    const tokenStyle = useAnimatedStyle(() => {
      const d = index - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const dist = Math.abs(d);
      const focus = Math.max(0, 1 - dist * 0.44);
      const p = polarPoint(cx, cy, rTokens + radialPulse.value, deg, isArabic);
      const rot = isArabic ? -deg : deg;
      return {
        opacity: edgeAlpha * Math.max(0.12, focus) * dimFactor,
        transform: [
          { translateX: p.x - 47 },
          { translateY: p.y - 24 },
          { rotate: `${rot}deg` },
          { scale: 0.8 + Math.max(0, 1 - dist * 0.7) * 0.25 },
        ],
      };
    });

    const renderToken = () => {
      if (slot.tokenVariant === 'free_pill') {
        return (
          <View
            style={[
              styles.stadiumPill,
              {
                borderColor:
                  slot.kind === 'day_off'
                    ? palette.mint
                    : isDarkMode
                    ? 'rgba(255,255,255,0.42)'
                    : 'rgba(30,27,53,0.34)',
                backgroundColor:
                  slot.kind === 'day_off'
                    ? isDarkMode
                      ? 'rgba(222,254,249,0.12)'
                      : 'rgba(0,232,222,0.14)'
                    : 'transparent',
              },
            ]}
          >
            <Text
              style={[
                styles.stadiumText,
                { color: slot.kind === 'day_off' ? palette.mint : palette.inkMuted },
              ]}
              numberOfLines={1}
            >
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (slot.tokenVariant === 'gap_pill') {
        return (
          <View
            style={[
              styles.gapPill,
              {
                borderColor: palette.rose,
                backgroundColor: palette.roseTint,
              },
            ]}
          >
            <Text style={[styles.gapText, { color: palette.rose }]} numberOfLines={1}>
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (slot.tokenVariant === 'start_pill') {
        return (
          <View
            style={[
              styles.solidPill,
              { backgroundColor: palette.lavender },
            ]}
          >
            <Text style={[styles.solidPillText, { color: palette.onLavender }]} numberOfLines={1}>
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (slot.tokenVariant === 'planned_pill') {
        return (
          <View
            style={[
              styles.stadiumPill,
              {
                borderColor: accent,
                backgroundColor: palette.surface,
              },
            ]}
          >
            <Text style={[styles.plannedText, { color: accent }]} numberOfLines={1}>
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (slot.tokenVariant === 'live_timer') {
        return (
          <View
            style={[
              styles.livePill,
              {
                backgroundColor: accent,
                shadowColor: accent,
              },
            ]}
          >
            <View style={[styles.liveDot, { backgroundColor: accentInk }]} />
            <Text style={[styles.liveText, { color: accentInk }]} numberOfLines={1}>
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (slot.tokenVariant === 'parallel_pair') {
        return (
          <View style={styles.pairRow}>
            <View
              style={[
                styles.circleToken,
                { backgroundColor: palette.lavender, borderColor: palette.ground },
              ]}
            >
              <Text style={[styles.circleText, { color: palette.onLavender }]} numberOfLines={1}>
                {slot.primaryTokenText}
              </Text>
            </View>
            <View
              style={[
                styles.pairTag,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.pairTagText, { color: palette.mint }]} numberOfLines={1}>
                {slot.secondaryTokenText || '2×'}
              </Text>
            </View>
          </View>
        );
      }

      if (slot.tokenVariant === 'micro_note' && slot.noteLines) {
        return (
          <View style={styles.noteBlock}>
            {slot.noteLines.slice(0, 2).map((line, i) => (
              <Text
                key={i}
                numberOfLines={1}
                style={[
                  styles.noteLine,
                  { color: i === 0 ? accent : palette.inkMuted },
                ]}
              >
                {line}
              </Text>
            ))}
          </View>
        );
      }

      if (slot.tokenVariant === 'stack_badges' && slot.stackBadges && slot.stackBadges.length > 0) {
        return (
          <View style={styles.stackRow}>
            {slot.stackBadges.slice(0, 3).map((b, idx) => (
              <View
                key={`${b.text}-${idx}`}
                style={[
                  styles.circleToken,
                  {
                    backgroundColor: b.bg,
                    borderColor: palette.ground,
                    marginLeft: idx === 0 ? 0 : -11,
                    zIndex: 4 - idx,
                  },
                ]}
              >
                <Text style={[styles.circleText, { color: b.fg }]} numberOfLines={1}>
                  {b.text}
                </Text>
              </View>
            ))}
          </View>
        );
      }

      return (
        <View
          style={[
            styles.circleToken,
            { backgroundColor: accent, borderColor: palette.ground },
          ]}
        >
          <Text style={[styles.circleText, { color: accentInk }]} numberOfLines={1}>
            {slot.primaryTokenText}
          </Text>
        </View>
      );
    };

    const tickColor = isMajorHighlight
      ? accent
      : isDarkMode
      ? 'rgba(255,255,255,0.88)'
      : 'rgba(30,27,53,0.82)';

    const minorColor = isDarkMode
      ? 'rgba(255,255,255,0.45)'
      : 'rgba(30,27,53,0.35)';

    return (
      <>
        <Animated.View
          pointerEvents="none"
          style={[styles.majorTick, { backgroundColor: tickColor }, tickStyle]}
        />
        {!isLast &&
          SUB_TICK_FRACTIONS.map((fraction) => (
            <CrownSubTick
              key={fraction}
              index={index}
              fraction={fraction}
              position={position}
              radialPulse={radialPulse}
              geometry={geometry}
              color={minorColor}
              dimFactor={dimFactor}
            />
          ))}
        <Animated.View style={[styles.labelWrap, labelStyle]}>
          <Pressable onPress={onPress} hitSlop={8}>
            <Text
              numberOfLines={1}
              style={[
                styles.radialLabel,
                {
                  color: slot.isNow
                    ? accent
                    : slot.kind === 'free'
                    ? palette.inkMuted
                    : palette.ink,
                },
              ]}
            >
              {slot.timeLabel}
            </Text>
          </Pressable>
        </Animated.View>
        <Animated.View style={[styles.tokenWrap, tokenStyle]}>
          <Pressable onPress={onPress} hitSlop={8} style={styles.tokenPress}>
            {renderToken()}
          </Pressable>
        </Animated.View>
      </>
    );
  }
);

WheelSlotNode.displayName = 'WheelSlotNode';

export const SpongyWheelChron: React.FC<SpongyWheelChronProps> = ({
  geometry,
  slots,
  targetIndex,
  spinNonce,
  dayReloadKey,
  activeBotFilter,
  isArabic,
  onFocusIndexChange,
  onPressSlot,
  onDragStart,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const count = slots.length;
  const maxIdx = Math.max(0, count - 1);

  const position = useSharedValue(Math.max(0, Math.min(maxIdx, targetIndex)));
  const startPos = useSharedValue(0);
  const lastHapticIdx = useSharedValue(Math.max(0, Math.min(maxIdx, targetIndex)));
  const radialPulse = useSharedValue(0);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hostRef = useRef<React.ComponentRef<typeof View> | null>(null);

  const fireTick = (idx: number) => {
    Haptics.selectionAsync().catch(() => {});
    onFocusIndexChange(idx);
  };

  useAnimatedReaction(
    () => {
      const clamped = Math.max(0, Math.min(maxIdx, position.value));
      return Math.round(clamped);
    },
    (rounded, prev) => {
      if (prev !== null && rounded !== prev && rounded !== lastHapticIdx.value) {
        lastHapticIdx.value = rounded;
        runOnJS(fireTick)(rounded);
      }
    },
    [maxIdx]
  );

  // Programmatic spin-to-slot (bot tap, voice dispatch, or day change)
  useEffect(() => {
    const safeTarget = Math.max(0, Math.min(maxIdx, targetIndex));
    lastHapticIdx.set(safeTarget);
    position.set(withSpring(safeTarget, SNAP_SPRING));
    onFocusIndexChange(safeTarget);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetIndex, spinNonce, maxIdx]);

  // Tactile radial compression/spring reload when switching days
  const prevDayKeyRef = useRef(dayReloadKey);
  useEffect(() => {
    if (prevDayKeyRef.current !== dayReloadKey) {
      prevDayKeyRef.current = dayReloadKey;
      radialPulse.value = withSequence(
        withTiming(-10, { duration: 110 }),
        withSpring(0, { damping: 14, stiffness: 200 })
      );
    }
  }, [dayReloadKey, radialPulse]);

  // Web mouse-wheel support
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = hostRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 24 : e.deltaY;
      const step = Math.max(-0.9, Math.min(0.9, delta / 110));
      const next = Math.max(0, Math.min(maxIdx, position.value + step));
      position.value = next;
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = setTimeout(() => {
        position.value = withSpring(Math.round(position.value), SNAP_SPRING);
      }, 120);
    };

    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      node.removeEventListener('wheel', handleWheel);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    };
  }, [maxIdx, position]);

  const panGesture = Gesture.Pan()
    .activeOffsetY([-6, 6])
    .failOffsetX([-20, 20])
    .onBegin(() => {
      cancelAnimation(position);
      startPos.set(position.value);
      if (onDragStart) {
        runOnJS(onDragStart)();
      }
    })
    .onUpdate((e) => {
      const rawDelta = -e.translationY / DRAG_PX_PER_SLOT;
      const next = startPos.value + rawDelta;
      if (next < 0) {
        position.set(next * 0.28);
      } else if (next > maxIdx) {
        position.set(maxIdx + (next - maxIdx) * 0.28);
      } else {
        position.set(next);
      }
    })
    .onEnd((e) => {
      const velocitySlots = -e.velocityY / DRAG_PX_PER_SLOT;
      if (Math.abs(velocitySlots) > 1.8) {
        position.set(
          withDecay(
            {
              velocity: velocitySlots * 0.42,
              deceleration: 0.992,
              clamp: [0, maxIdx],
            },
            (finished) => {
              if (finished) {
                position.set(withSpring(Math.round(position.value), SNAP_SPRING));
              }
            }
          )
        );
      } else {
        const projected = Math.max(0, Math.min(maxIdx, Math.round(position.value + velocitySlots * 0.14)));
        position.set(withSpring(projected, SNAP_SPRING));
      }
    });

  const guideStroke = isDarkMode
    ? 'rgba(255,255,255,0.06)'
    : 'rgba(30,27,53,0.07)';
  const innerGuideStroke = isDarkMode
    ? 'rgba(219,212,253,0.07)'
    : 'rgba(108,56,233,0.08)';

  return (
    <GestureDetector gesture={panGesture}>
      <View
        ref={hostRef}
        style={[
          styles.canvas,
          { width: geometry.width, height: geometry.height },
        ]}
        collapsable={false}
      >
        {/* Subtle Concentric Guide Arcs */}
        <Svg
          width={geometry.width}
          height={geometry.height}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Circle
            cx={geometry.cx}
            cy={geometry.cy}
            r={geometry.rTicks}
            fill="none"
            stroke={guideStroke}
            strokeWidth={1}
          />
          <Circle
            cx={geometry.botOriginX}
            cy={geometry.botOriginY}
            r={geometry.rBots}
            fill="none"
            stroke={innerGuideStroke}
            strokeWidth={1}
            strokeDasharray="3 6"
          />
        </Svg>

        {/* Ambient Continuous Watch-Crown Ticks beyond first & last slots */}
        {[-3, -2, -1, count, count + 1, count + 2].map((extIdx) => {
          const ambientMajorColor = isDarkMode
            ? 'rgba(255,255,255,0.62)'
            : 'rgba(30,27,53,0.52)';
          const ambientMinorColor = isDarkMode
            ? 'rgba(255,255,255,0.42)'
            : 'rgba(30,27,53,0.32)';
          return (
            <React.Fragment key={`amb_${extIdx}`}>
              <CrownMajorTick
                index={extIdx}
                position={position}
                radialPulse={radialPulse}
                geometry={geometry}
                color={ambientMajorColor}
              />
              {extIdx < count + 2 &&
                SUB_TICK_FRACTIONS.map((fraction) => (
                  <CrownSubTick
                    key={`amb_${extIdx}_${fraction}`}
                    index={extIdx}
                    fraction={fraction}
                    position={position}
                    radialPulse={radialPulse}
                    geometry={geometry}
                    color={ambientMinorColor}
                    dimFactor={1}
                  />
                ))}
            </React.Fragment>
          );
        })}

        {/* Per-Slot Chronometer Ticks + Labels + Action Tokens */}
        {slots.map((slot, index) => {
          const isDimmed =
            activeBotFilter !== null && !slot.bots.includes(activeBotFilter);
          return (
            <WheelSlotNode
              key={slot.id}
              slot={slot}
              index={index}
              position={position}
              radialPulse={radialPulse}
              geometry={geometry}
              palette={palette}
              isDarkMode={isDarkMode}
              isDimmed={isDimmed}
              isLast={index === count - 1}
              onPress={() => onPressSlot(slot, index)}
            />
          );
        })}
      </View>
    </GestureDetector>
  );
};

const styles = StyleSheet.create({
  canvas: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 10,
  },
  majorTick: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 24,
    height: 2.2,
    borderRadius: 2,
  },
  labelWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 52,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radialLabel: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
  },
  tokenWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 94,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tokenPress: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stadiumPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stadiumText: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  plannedText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  gapPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.4,
    borderStyle: 'dashed',
  },
  gapText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  solidPill: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
  },
  solidPillText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveText: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stackRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pairRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  pairTag: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pairTagText: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '800',
  },
  circleToken: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1.8,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0E0F14',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  circleText: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  noteBlock: {
    maxWidth: 84,
    alignItems: 'center',
  },
  noteLine: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '700',
    lineHeight: 11,
    textAlign: 'center',
  },
});
