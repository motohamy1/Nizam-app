import React, { useEffect, useId, useRef } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type { CrewBotKey } from './FreeCrewDock';
import { MONO_FONT, getSpongyPalette, type SpongyPalette } from './spongyTheme';
import { polarPoint, type WheelGeometry } from './spongyWheelGeometry';
import type {
  WheelActionMarker,
  WheelChronSlot,
  WheelRailSegment,
  WheelRailState,
} from './spongyWheelSlots';

const AnimatedPath = Animated.createAnimatedComponent(Path);

interface SpongyWheelChronProps {
  geometry: WheelGeometry;
  slots: WheelChronSlot[];
  railSegments?: WheelRailSegment[];
  targetIndex: number;
  spinNonce: number;
  dayReloadKey: string;
  activeBotFilter: CrewBotKey | null;
  isArabic: boolean;
  onFocusIndexChange: (index: number) => void;
  onPressSlot: (slot: WheelChronSlot, index: number) => void;
  onDragStart?: () => void;
  onRunTask?: (todo: any) => void;
  onPauseTask?: (todo: any) => void;
  onCompleteTask?: (todo: any) => void;
  onCycleActiveTask?: () => void;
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

const RAIL_STATES: WheelRailState[] = [
  'idle',
  'unlogged',
  'rest',
  'drift',
  'reactive',
  'focus',
  'focus_live_preview',
  'focus_live',
];

const RAIL_LINE_DASH = 1.6;
const RAIL_LINE_GAP = 6.4;
const RAIL_LINE_PERIOD = RAIL_LINE_DASH + RAIL_LINE_GAP;
const RAIL_LINE_DASHARRAY = `${RAIL_LINE_DASH} ${RAIL_LINE_GAP}`;

function buildRailArcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  isArabic: boolean
): string {
  'worklet';
  if (startDeg - endDeg <= 0.02) return 'M 0 0';
  const p1 = polarPoint(cx, cy, r, startDeg, isArabic);
  const p2 = polarPoint(cx, cy, r, endDeg, isArabic);
  const largeArc = startDeg - endDeg > 180 ? 1 : 0;
  const sweep = isArabic ? 1 : 0;
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} ${sweep} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

interface RailVisualSpec {
  fillHex: string;
  baseOpacity: number;
  lineHex: string;
  lineOpacity: number;
  glowHex: string;
  glowOpacity: number;
  thickness: number;
  hasGlow: boolean;
}

function railSpecForState(
  state: WheelRailState,
  isDarkMode: boolean
): RailVisualSpec {
  switch (state) {
    case 'focus_live':
      return {
        fillHex: isDarkMode ? '#4ADE80' : '#16A34A',
        baseOpacity: 1,
        lineHex: isDarkMode ? '#0A2414' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.36 : 0.5,
        glowHex: '#4ADE80',
        glowOpacity: isDarkMode ? 0.34 : 0.24,
        thickness: 30,
        hasGlow: true,
      };
    case 'focus_live_preview':
      return {
        fillHex: isDarkMode ? '#4ADE80' : '#16A34A',
        baseOpacity: isDarkMode ? 0.84 : 0.82,
        lineHex: isDarkMode ? '#0A2414' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.32 : 0.45,
        glowHex: '#4ADE80',
        glowOpacity: isDarkMode ? 0.24 : 0.18,
        thickness: 28.5,
        hasGlow: true,
      };
    case 'focus':
      return {
        fillHex: isDarkMode ? '#34D399' : '#16A34A',
        baseOpacity: 0.94,
        lineHex: isDarkMode ? '#082218' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.34 : 0.46,
        glowHex: '#34D399',
        glowOpacity: isDarkMode ? 0.24 : 0.18,
        thickness: 25.5,
        hasGlow: true,
      };
    case 'reactive':
      return {
        fillHex: isDarkMode ? '#FBBF24' : '#D97706',
        baseOpacity: 0.9,
        lineHex: isDarkMode ? '#2D1804' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.34 : 0.44,
        glowHex: '#FBBF24',
        glowOpacity: isDarkMode ? 0.22 : 0.16,
        thickness: 24,
        hasGlow: true,
      };
    case 'drift':
      return {
        fillHex: isDarkMode ? '#FB7185' : '#E11D48',
        baseOpacity: 0.94,
        lineHex: isDarkMode ? '#300812' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.34 : 0.46,
        glowHex: '#FB7185',
        glowOpacity: isDarkMode ? 0.24 : 0.18,
        thickness: 25.5,
        hasGlow: true,
      };
    case 'rest':
      return {
        fillHex: isDarkMode ? '#94A3B8' : '#64748B',
        baseOpacity: isDarkMode ? 0.48 : 0.4,
        lineHex: isDarkMode ? '#E2E8F0' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.34 : 0.48,
        glowHex: '#94A3B8',
        glowOpacity: 0,
        thickness: 19.5,
        hasGlow: false,
      };
    case 'unlogged':
      return {
        fillHex: isDarkMode ? '#FBBF24' : '#D97706',
        baseOpacity: isDarkMode ? 0.3 : 0.26,
        lineHex: isDarkMode ? '#FEF3C7' : '#92400E',
        lineOpacity: isDarkMode ? 0.36 : 0.36,
        glowHex: '#FBBF24',
        glowOpacity: 0,
        thickness: 18,
        hasGlow: false,
      };
    case 'idle':
    default:
      return {
        fillHex: isDarkMode ? '#94A3B8' : '#1E1B35',
        baseOpacity: isDarkMode ? 0.14 : 0.1,
        lineHex: isDarkMode ? '#FFFFFF' : '#1E1B35',
        lineOpacity: isDarkMode ? 0.16 : 0.15,
        glowHex: '#94A3B8',
        glowOpacity: 0,
        thickness: 28.5,
        hasGlow: false,
      };
  }
}

interface ContinuousBaseRailProps {
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  geometry: WheelGeometry;
  spec: RailVisualSpec;
  barGradId: string;
  lineGradId: string;
}

const ContinuousBaseRail: React.FC<ContinuousBaseRailProps> = React.memo(
  ({ position, radialPulse, geometry, spec, barGradId, lineGradId }) => {
    const {
      cx,
      cy,
      rProgressRail,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      isArabic,
    } = geometry;

    const barProps = useAnimatedProps(() => {
      const r = rProgressRail + radialPulse.value;
      return {
        d: buildRailArcPath(cx, cy, r, maxVisibleDeg, minVisibleDeg, isArabic),
      };
    });

    const lineProps = useAnimatedProps(() => {
      const r = rProgressRail + radialPulse.value;
      const slotArcPx = ((stepDeg * Math.PI) / 180) * r;
      const startSlotPos = position.value - (maxVisibleDeg - focalDeg) / stepDeg;
      const rawOffset = (startSlotPos * slotArcPx) % RAIL_LINE_PERIOD;
      const dashOffset = rawOffset < 0 ? rawOffset + RAIL_LINE_PERIOD : rawOffset;
      return {
        d: buildRailArcPath(cx, cy, r, maxVisibleDeg, minVisibleDeg, isArabic),
        strokeDashoffset: dashOffset,
      };
    });

    const railScale = Math.min(
      1.08,
      Math.max(0.82, Math.min(geometry.width, 520) / 390)
    );
    const barWidth = spec.thickness * railScale;
    const lineWidth = Math.max(8, barWidth * 0.54);

    return (
      <>
        <AnimatedPath
          animatedProps={barProps}
          fill="none"
          stroke={`url(#${barGradId})`}
          strokeWidth={barWidth}
          strokeLinecap="butt"
          strokeOpacity={spec.baseOpacity}
        />
        <AnimatedPath
          animatedProps={lineProps}
          fill="none"
          stroke={`url(#${lineGradId})`}
          strokeWidth={lineWidth}
          strokeLinecap="butt"
          strokeDasharray={RAIL_LINE_DASHARRAY}
          strokeOpacity={spec.lineOpacity}
        />
      </>
    );
  }
);

ContinuousBaseRail.displayName = 'ContinuousBaseRail';

interface ContinuousRailSegmentProps {
  segment: WheelRailSegment;
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  livePulse: SharedValue<number>;
  geometry: WheelGeometry;
  spec: RailVisualSpec;
  barGradId: string;
  lineGradId: string;
  glowGradId: string;
  dimFactor: number;
}

const ContinuousRailSegment: React.FC<ContinuousRailSegmentProps> = React.memo(
  ({
    segment,
    position,
    radialPulse,
    livePulse,
    geometry,
    spec,
    barGradId,
    lineGradId,
    glowGradId,
    dimFactor,
  }) => {
    const {
      cx,
      cy,
      rProgressRail,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      isArabic,
    } = geometry;

    const isLive =
      segment.state === 'focus_live' || segment.state === 'focus_live_preview';
    const railScale = Math.min(
      1.08,
      Math.max(0.82, Math.min(geometry.width, 520) / 390)
    );
    const barWidth = spec.thickness * railScale;
    const lineWidth = Math.max(8, barWidth * 0.54);

    const glowProps = useAnimatedProps(() => {
      const startDegRaw = focalDeg - (segment.startSlotPos - position.value) * stepDeg;
      const endDegRaw = focalDeg - (segment.endSlotPos - position.value) * stepDeg;
      const clampedStartDeg = Math.min(maxVisibleDeg, startDegRaw);
      const clampedEndDeg = Math.max(minVisibleDeg, endDegRaw);
      if (clampedStartDeg - clampedEndDeg <= 0.02) {
        return { d: 'M 0 0', strokeOpacity: 0 };
      }
      const r = rProgressRail + radialPulse.value;
      const pulseBoost = isLive ? livePulse.value * 0.18 : 0;
      return {
        d: buildRailArcPath(cx, cy, r, clampedStartDeg, clampedEndDeg, isArabic),
        strokeOpacity: Math.min(1, (spec.glowOpacity + pulseBoost) * dimFactor),
      };
    });

    const barProps = useAnimatedProps(() => {
      const startDegRaw = focalDeg - (segment.startSlotPos - position.value) * stepDeg;
      const endDegRaw = focalDeg - (segment.endSlotPos - position.value) * stepDeg;
      const clampedStartDeg = Math.min(maxVisibleDeg, startDegRaw);
      const clampedEndDeg = Math.max(minVisibleDeg, endDegRaw);
      if (clampedStartDeg - clampedEndDeg <= 0.02) {
        return { d: 'M 0 0', strokeOpacity: 0 };
      }
      const r = rProgressRail + radialPulse.value;
      const pulseBoost = isLive ? livePulse.value * 0.12 : 0;
      return {
        d: buildRailArcPath(cx, cy, r, clampedStartDeg, clampedEndDeg, isArabic),
        strokeOpacity: Math.min(1, (spec.baseOpacity + pulseBoost) * dimFactor),
      };
    });

    const lineProps = useAnimatedProps(() => {
      const startDegRaw = focalDeg - (segment.startSlotPos - position.value) * stepDeg;
      const endDegRaw = focalDeg - (segment.endSlotPos - position.value) * stepDeg;
      const clampedStartDeg = Math.min(maxVisibleDeg, startDegRaw);
      const clampedEndDeg = Math.max(minVisibleDeg, endDegRaw);
      if (clampedStartDeg - clampedEndDeg <= 0.02) {
        return { d: 'M 0 0', strokeOpacity: 0, strokeDashoffset: 0 };
      }
      const r = rProgressRail + radialPulse.value;
      const slotArcPx = ((stepDeg * Math.PI) / 180) * r;
      const clampedStartSlotPos =
        position.value - (clampedStartDeg - focalDeg) / stepDeg;
      const rawOffset = (clampedStartSlotPos * slotArcPx) % RAIL_LINE_PERIOD;
      const dashOffset = rawOffset < 0 ? rawOffset + RAIL_LINE_PERIOD : rawOffset;
      return {
        d: buildRailArcPath(cx, cy, r, clampedStartDeg, clampedEndDeg, isArabic),
        strokeOpacity: Math.min(1, spec.lineOpacity * dimFactor),
        strokeDashoffset: dashOffset,
      };
    });

    return (
      <>
        {spec.hasGlow && (
          <AnimatedPath
            animatedProps={glowProps}
            fill="none"
            stroke={`url(#${glowGradId})`}
            strokeWidth={barWidth + 8}
            strokeLinecap="round"
          />
        )}
        <AnimatedPath
          animatedProps={barProps}
          fill="none"
          stroke={`url(#${barGradId})`}
          strokeWidth={barWidth}
          strokeLinecap="round"
        />
        <AnimatedPath
          animatedProps={lineProps}
          fill="none"
          stroke={`url(#${lineGradId})`}
          strokeWidth={lineWidth}
          strokeLinecap="butt"
          strokeDasharray={RAIL_LINE_DASHARRAY}
        />
      </>
    );
  }
);

ContinuousRailSegment.displayName = 'ContinuousRailSegment';

interface OuterActionBeadProps {
  index: number;
  markers: WheelActionMarker[];
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  geometry: WheelGeometry;
  palette: SpongyPalette;
  isDarkMode: boolean;
  dimFactor: number;
  onPress: () => void;
}

const OuterActionBead: React.FC<OuterActionBeadProps> = React.memo(
  ({
    index,
    markers,
    position,
    radialPulse,
    geometry,
    palette,
    isDarkMode,
    dimFactor,
    onPress,
  }) => {
    const primary = markers[markers.length - 1];
    const extraCount = markers.length - 1;
    const accent = accentColorForKey(primary.accentKey, palette);
    const {
      cx,
      cy,
      rProgressRail,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      fadeStartLowDeg,
      fadeStartHighDeg,
      isArabic,
    } = geometry;

    const beadStyle = useAnimatedStyle(() => {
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
      const focus = Math.max(0, 1 - dist * 0.55);
      const p = polarPoint(cx, cy, rProgressRail + radialPulse.value, deg, isArabic);
      return {
        opacity: edgeAlpha * Math.max(0.28, focus) * dimFactor,
        transform: [
          { translateX: p.x - 13 },
          { translateY: p.y - 13 },
          { scale: 0.84 + focus * 0.2 },
        ],
      };
    });

    return (
      <Animated.View style={[styles.actionBeadWrap, beadStyle]}>
        <Pressable
          onPress={onPress}
          hitSlop={10}
          style={[
            styles.actionBead,
            {
              backgroundColor: isDarkMode ? '#141621' : '#FFFFFF',
              borderColor: accent,
              shadowColor: accent,
            },
          ]}
        >
          <Ionicons name={primary.icon as any} size={12} color={accent} />
          {extraCount > 0 && (
            <View
              style={[
                styles.actionCountBadge,
                { backgroundColor: accent, borderColor: palette.ground },
              ]}
            >
              <Text style={[styles.actionCountText, { color: palette.onLime }]}>
                +{extraCount}
              </Text>
            </View>
          )}
        </Pressable>
      </Animated.View>
    );
  }
);

OuterActionBead.displayName = 'OuterActionBead';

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
  onRunTask?: (todo: any) => void;
  onPauseTask?: (todo: any) => void;
  onCompleteTask?: (todo: any) => void;
  onCycleActiveTask?: () => void;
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
    onRunTask,
    onPauseTask,
    onCompleteTask,
    onCycleActiveTask,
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
    const isRichTaskCard =
      slot.tokenVariant === 'planned_pill' ||
      (slot.tokenVariant === 'live_timer' &&
        Boolean(slot.runningTodo || (slot.todo && slot.taskStatus === 'paused')));
    const taskCardW = Math.min(186, Math.max(154, Math.round(geometry.width * 0.46)));
    const taskCardH = 68;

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
        transform: isRichTaskCard
          ? [
              { translateX: isArabic ? p.x - (taskCardW - 24) : p.x - 24 },
              { translateY: p.y - taskCardH / 2 },
              { rotate: `${rot}deg` },
              { scale: 0.9 + Math.max(0, 1 - dist * 0.7) * 0.1 },
            ]
          : [
              { translateX: p.x - 59 },
              { translateY: p.y - 24 },
              { rotate: `${rot}deg` },
              { scale: 0.84 + Math.max(0, 1 - dist * 0.7) * 0.2 },
            ],
      };
    });

    const renderToken = () => {
      if (slot.tokenVariant === 'quiet_hour') {
        return (
          <View
            style={[
              styles.quietDot,
              {
                backgroundColor: isDarkMode
                  ? 'rgba(255,255,255,0.16)'
                  : 'rgba(30,27,53,0.16)',
              },
            ]}
          />
        );
      }

      if (slot.tokenVariant === 'unlogged_pill') {
        return (
          <View
            style={[
              styles.unloggedPill,
              {
                borderColor: isDarkMode
                  ? 'rgba(251,191,36,0.38)'
                  : 'rgba(217,119,6,0.38)',
                backgroundColor: isDarkMode
                  ? 'rgba(251,191,36,0.08)'
                  : 'rgba(217,119,6,0.08)',
              },
            ]}
          >
            <Text
              style={[
                styles.unloggedText,
                { color: isDarkMode ? '#FBBF24' : '#B45309' },
              ]}
              numberOfLines={1}
            >
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (slot.tokenVariant === 'activity_chip') {
        return (
          <View
            style={[
              styles.activityChip,
              {
                backgroundColor: isDarkMode
                  ? 'rgba(24,25,34,0.92)'
                  : 'rgba(255,255,255,0.95)',
                borderColor: accent,
              },
            ]}
          >
            <View style={[styles.activityDot, { backgroundColor: accent }]} />
            <Text
              style={[styles.activityTitle, { color: palette.ink }]}
              numberOfLines={1}
            >
              {slot.primaryTokenText}
            </Text>
            {slot.secondaryTokenText ? (
              <Text
                style={[styles.activityDur, { color: accent }]}
                numberOfLines={1}
              >
                {slot.secondaryTokenText}
              </Text>
            ) : null}
          </View>
        );
      }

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

      if (isRichTaskCard) {
        const taskDoc = slot.runningTodo || slot.todo;
        const taskStatus = slot.taskStatus || taskDoc?.status || 'not_started';
        const isRunning = taskStatus === 'in_progress';
        const isPaused = taskStatus === 'paused';
        const statusLabel = isRunning
          ? isArabic
            ? 'نشط'
            : 'LIVE'
          : isPaused
          ? isArabic
            ? 'متوقف'
            : 'PAUSED'
          : isArabic
          ? 'مهمة'
          : 'TASK';
        const badgeBg = isRunning
          ? palette.lime
          : isPaused
          ? palette.cream
          : palette.surfaceHigh;
        const badgeFg = isRunning
          ? palette.onLime
          : isPaused
          ? palette.onCream
          : accent;

        return (
          <View
            style={[
              styles.richTaskCard,
              {
                width: taskCardW,
                minHeight: 62,
                backgroundColor: palette.surface,
                borderColor: isRunning ? palette.lime : palette.border,
              },
              isArabic
                ? { borderRightWidth: 3, borderRightColor: accent }
                : { borderLeftWidth: 3, borderLeftColor: accent },
            ]}
          >
            <View
              style={[
                styles.richTaskRow,
                isArabic && styles.richTaskRowRtl,
              ]}
            >
              <View style={[styles.activityDot, { backgroundColor: accent }]} />
              <Text
                style={[
                  styles.richTaskTitle,
                  { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
                ]}
                numberOfLines={1}
              >
                {slot.primaryTokenText}
              </Text>
              {slot.secondaryTokenText && slot.secondaryTokenText !== statusLabel ? (
                <Text
                  style={[
                    styles.richTaskReadout,
                    { color: isRunning ? palette.lime : isPaused ? palette.cream : palette.inkMuted },
                  ]}
                  numberOfLines={1}
                >
                  {slot.secondaryTokenText}
                </Text>
              ) : null}
            </View>

            <View
              style={[
                styles.richTaskFooter,
                isArabic && styles.richTaskRowRtl,
              ]}
            >
              <View style={[styles.richTaskMetaGroup, isArabic && styles.richTaskRowRtl]}>
                <View style={[styles.richTaskStatusBadge, { backgroundColor: badgeBg }]}>
                  <Text style={[styles.richTaskStatusText, { color: badgeFg }]}>
                    {statusLabel}
                  </Text>
                </View>

                {slot.activeTaskPosition && slot.activeTaskPosition.total > 1 && onCycleActiveTask ? (
                  <Pressable
                    hitSlop={6}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      onCycleActiveTask();
                    }}
                    style={[
                      styles.richTaskCycleBadge,
                      {
                        backgroundColor: palette.surfaceHigh,
                        borderColor: palette.border,
                      },
                    ]}
                    accessibilityLabel={isArabic ? 'المهمة النشطة التالية' : 'Next active task'}
                  >
                    <Text style={[styles.richTaskCycleText, { color: palette.ink }]}>
                      {slot.activeTaskPosition.index + 1}/{slot.activeTaskPosition.total}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {taskDoc && (onRunTask || onPauseTask || onCompleteTask) ? (
                <View style={[styles.richTaskBtns, isArabic && styles.richTaskRowRtl]}>
                  {isRunning && onPauseTask ? (
                    <Pressable
                      hitSlop={6}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        onPauseTask(taskDoc);
                      }}
                      style={[
                        styles.richTaskIconBtn,
                        { backgroundColor: palette.cream },
                      ]}
                      accessibilityLabel={isArabic ? 'إيقاف مؤقت' : 'Pause'}
                    >
                      <Ionicons name="pause" size={12} color={palette.onCream} />
                    </Pressable>
                  ) : onRunTask ? (
                    <Pressable
                      hitSlop={6}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        onRunTask(taskDoc);
                      }}
                      style={[
                        styles.richTaskIconBtn,
                        { backgroundColor: palette.lime },
                      ]}
                      accessibilityLabel={
                        isPaused
                          ? isArabic
                            ? 'متابعة'
                            : 'Continue'
                          : isArabic
                          ? 'ابدأ'
                          : 'Start'
                      }
                    >
                      <Ionicons name="play" size={12} color={palette.onLime} />
                    </Pressable>
                  ) : null}

                  {onCompleteTask ? (
                    <Pressable
                      hitSlop={6}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        onCompleteTask(taskDoc);
                      }}
                      style={[
                        styles.richTaskIconBtn,
                        {
                          backgroundColor: palette.surfaceHigh,
                          borderWidth: 1,
                          borderColor: palette.border,
                        },
                      ]}
                      accessibilityLabel={isArabic ? 'إنهاء المهمة' : 'Finish task'}
                    >
                      <Ionicons name="checkmark" size={13} color={palette.ink} />
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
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
        {slot.actionMarkers && slot.actionMarkers.length > 0 && (
          <OuterActionBead
            index={index}
            markers={slot.actionMarkers}
            position={position}
            radialPulse={radialPulse}
            geometry={geometry}
            palette={palette}
            isDarkMode={isDarkMode}
            dimFactor={dimFactor}
            onPress={onPress}
          />
        )}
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
        <Animated.View
          style={[
            styles.tokenWrap,
            isRichTaskCard && { width: taskCardW, height: taskCardH },
            tokenStyle,
          ]}
        >
          <Pressable
            onPress={onPress}
            hitSlop={8}
            style={[
              styles.tokenPress,
              isRichTaskCard && { width: taskCardW, height: taskCardH },
            ]}
          >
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
  railSegments = [],
  targetIndex,
  spinNonce,
  dayReloadKey,
  activeBotFilter,
  isArabic,
  onFocusIndexChange,
  onPressSlot,
  onDragStart,
  onRunTask,
  onPauseTask,
  onCompleteTask,
  onCycleActiveTask,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const rawGradPrefix = useId();
  const gradPrefix = rawGradPrefix.replace(/[^a-zA-Z0-9_-]/g, '');
  const count = slots.length;
  const maxIdx = Math.max(0, count - 1);

  const position = useSharedValue(Math.max(0, Math.min(maxIdx, targetIndex)));
  const startPos = useSharedValue(0);
  const lastHapticIdx = useSharedValue(Math.max(0, Math.min(maxIdx, targetIndex)));
  const radialPulse = useSharedValue(0);
  const livePulse = useSharedValue(0);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hostRef = useRef<React.ComponentRef<typeof View> | null>(null);

  const hasLiveFocus = railSegments.some(
    (s) => s.state === 'focus_live' || s.state === 'focus_live_preview'
  );
  useEffect(() => {
    if (hasLiveFocus) {
      livePulse.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 1100, easing: Easing.inOut(Easing.sin) })
        ),
        -1,
        false
      );
    } else {
      cancelAnimation(livePulse);
      livePulse.value = 0;
    }
    return () => {
      cancelAnimation(livePulse);
    };
  }, [hasLiveFocus, livePulse]);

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

  const yTop =
    geometry.cy -
    geometry.rProgressRail * Math.sin((geometry.maxVisibleDeg * Math.PI) / 180);
  const yFadeHigh =
    geometry.cy -
    geometry.rProgressRail * Math.sin((geometry.fadeStartHighDeg * Math.PI) / 180);
  const yFadeLow =
    geometry.cy -
    geometry.rProgressRail * Math.sin((geometry.fadeStartLowDeg * Math.PI) / 180);
  const yBottom =
    geometry.cy -
    geometry.rProgressRail * Math.sin((geometry.minVisibleDeg * Math.PI) / 180);
  const ySpan = Math.max(1, yBottom - yTop);
  const stopHigh = Math.max(0.01, Math.min(0.49, (yFadeHigh - yTop) / ySpan));
  const stopLow = Math.max(0.51, Math.min(0.99, (yFadeLow - yTop) / ySpan));
  const idleRailSpec = railSpecForState('idle', isDarkMode);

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
        {/* Subtle Concentric Guide Arcs & Continuous Outer Progress Rail */}
        <Svg
          width={geometry.width}
          height={geometry.height}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            {RAIL_STATES.map((state) => {
              const spec = railSpecForState(state, isDarkMode);
              return (
                <React.Fragment key={`defs_${state}`}>
                  <LinearGradient
                    id={`${gradPrefix}_bar_${state}`}
                    gradientUnits="userSpaceOnUse"
                    x1={0}
                    y1={yTop}
                    x2={0}
                    y2={yBottom}
                  >
                    <Stop offset={0} stopColor={spec.fillHex} stopOpacity={0} />
                    <Stop offset={stopHigh} stopColor={spec.fillHex} stopOpacity={1} />
                    <Stop offset={stopLow} stopColor={spec.fillHex} stopOpacity={1} />
                    <Stop offset={1} stopColor={spec.fillHex} stopOpacity={0} />
                  </LinearGradient>
                  <LinearGradient
                    id={`${gradPrefix}_line_${state}`}
                    gradientUnits="userSpaceOnUse"
                    x1={0}
                    y1={yTop}
                    x2={0}
                    y2={yBottom}
                  >
                    <Stop offset={0} stopColor={spec.lineHex} stopOpacity={0} />
                    <Stop offset={stopHigh} stopColor={spec.lineHex} stopOpacity={1} />
                    <Stop offset={stopLow} stopColor={spec.lineHex} stopOpacity={1} />
                    <Stop offset={1} stopColor={spec.lineHex} stopOpacity={0} />
                  </LinearGradient>
                  {spec.hasGlow && (
                    <LinearGradient
                      id={`${gradPrefix}_glow_${state}`}
                      gradientUnits="userSpaceOnUse"
                      x1={0}
                      y1={yTop}
                      x2={0}
                      y2={yBottom}
                    >
                      <Stop offset={0} stopColor={spec.glowHex} stopOpacity={0} />
                      <Stop offset={stopHigh} stopColor={spec.glowHex} stopOpacity={1} />
                      <Stop offset={stopLow} stopColor={spec.glowHex} stopOpacity={1} />
                      <Stop offset={1} stopColor={spec.glowHex} stopOpacity={0} />
                    </LinearGradient>
                  )}
                </React.Fragment>
              );
            })}
          </Defs>
          <ContinuousBaseRail
            position={position}
            radialPulse={radialPulse}
            geometry={geometry}
            spec={idleRailSpec}
            barGradId={`${gradPrefix}_bar_idle`}
            lineGradId={`${gradPrefix}_line_idle`}
          />
          {railSegments.map((segment) => {
            const spec = railSpecForState(segment.state, isDarkMode);
            const dimFactor =
              activeBotFilter !== null && !segment.bots.includes(activeBotFilter)
                ? 0.2
                : 1;
            return (
              <ContinuousRailSegment
                key={segment.id}
                segment={segment}
                position={position}
                radialPulse={radialPulse}
                livePulse={livePulse}
                geometry={geometry}
                spec={spec}
                barGradId={`${gradPrefix}_bar_${segment.state}`}
                lineGradId={`${gradPrefix}_line_${segment.state}`}
                glowGradId={`${gradPrefix}_glow_${segment.state}`}
                dimFactor={dimFactor}
              />
            );
          })}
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
              onRunTask={onRunTask}
              onPauseTask={onPauseTask}
              onCompleteTask={onCompleteTask}
              onCycleActiveTask={onCycleActiveTask}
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
    width: 118,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  unloggedPill: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unloggedText: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '800',
  },
  activityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 116,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  activityDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  activityTitle: {
    fontSize: 10,
    fontWeight: '700',
    flexShrink: 1,
  },
  activityDur: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '800',
    flexShrink: 0,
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
  plannedPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 116,
    paddingHorizontal: 9,
    paddingVertical: 6,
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
  actionBeadWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 18,
  },
  actionBead: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.42,
    shadowRadius: 6,
    elevation: 4,
  },
  actionCountBadge: {
    position: 'absolute',
    top: -4,
    right: -5,
    minWidth: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCountText: {
    fontFamily: MONO_FONT,
    fontSize: 7.5,
    fontWeight: '900',
  },
  richTaskCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 5,
  },
  richTaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  richTaskRowRtl: {
    flexDirection: 'row-reverse',
  },
  richTaskTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 11.5,
    fontWeight: '800',
  },
  richTaskReadout: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  richTaskFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  richTaskStatusBadge: {
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  richTaskMetaGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  richTaskCycleBadge: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  richTaskCycleText: {
    fontFamily: MONO_FONT,
    fontSize: 8,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  richTaskStatusText: {
    fontFamily: MONO_FONT,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  richTaskBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  richTaskIconBtn: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
