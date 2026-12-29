import React, { useEffect, useId, useMemo, useRef } from 'react';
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
import { useIsFocused } from 'expo-router';
import useTheme from '@/hooks/useTheme';
import { useSharedSecondTick } from '@/hooks/useSharedClock';
import type { CrewBotKey } from './FreeCrewDock';
import { MONO_FONT, getSpongyPalette, type SpongyPalette } from './spongyTheme';
import {
  buildRoundedArcCapsulePath,
  polarPoint,
  type WheelGeometry,
} from './spongyWheelGeometry';
import type {
  WheelActionMarker,
  WheelChronSlot,
  WheelRailSegment,
  WheelRailState,
} from './spongyWheelSlots';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface SpongyWheelChronProps {
  geometry: WheelGeometry;
  slots: WheelChronSlot[];
  railSegments?: WheelRailSegment[];
  startHour: number;
  endHour: number;
  nowHourPos: number | null;
  targetHourPos: number;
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

const DRAG_PX_PER_HOUR = 88;
const SNAP_SPRING = { damping: 22, stiffness: 210, mass: 0.9 };
const SUB_TICK_FRACTIONS = [0.25, 0.5, 0.75] as const;

const RAIL_STATES: WheelRailState[] = [
  'idle',
  'unlogged',
  'rest',
  'drift',
  'reactive',
  'focus',
  'focus_paused',
  'focus_planned',
  'focus_live',
];

const RAIL_LINE_DASH = 1.6;
const RAIL_LINE_GAP = 6.4;
const RAIL_LINE_PERIOD = RAIL_LINE_DASH + RAIL_LINE_GAP;
const RAIL_LINE_DASHARRAY = `${RAIL_LINE_DASH} ${RAIL_LINE_GAP}`;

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

function formatLiveClock(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatHourTickLabel(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  return `${String(h).padStart(2, '0')}:00`;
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

function railSpecForState(state: WheelRailState, isDarkMode: boolean): RailVisualSpec {
  switch (state) {
    case 'focus_live':
      return {
        fillHex: isDarkMode ? '#4ADE80' : '#16A34A',
        baseOpacity: 1,
        lineHex: isDarkMode ? '#0A2414' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.34 : 0.45,
        glowHex: '#4ADE80',
        glowOpacity: isDarkMode ? 0.3 : 0.2,
        thickness: 24,
        hasGlow: true,
      };
    case 'focus_planned':
      return {
        fillHex: isDarkMode ? '#4ADE80' : '#16A34A',
        baseOpacity: 1,
        lineHex: isDarkMode ? '#4ADE80' : '#16A34A',
        lineOpacity: 0.08,
        glowHex: '#4ADE80',
        glowOpacity: 0,
        thickness: 24,
        hasGlow: false,
      };
    case 'focus_paused':
      return {
        fillHex: isDarkMode ? '#64748B' : '#94A3B8',
        baseOpacity: isDarkMode ? 0.62 : 0.56,
        lineHex: isDarkMode ? '#CBD5E1' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.28 : 0.42,
        glowHex: '#64748B',
        glowOpacity: 0,
        thickness: 22,
        hasGlow: false,
      };
    case 'focus':
      return {
        fillHex: isDarkMode ? '#34D399' : '#16A34A',
        baseOpacity: 0.92,
        lineHex: isDarkMode ? '#082218' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.3 : 0.42,
        glowHex: '#34D399',
        glowOpacity: isDarkMode ? 0.2 : 0.14,
        thickness: 22,
        hasGlow: true,
      };
    case 'reactive':
      return {
        fillHex: isDarkMode ? '#FBBF24' : '#D97706',
        baseOpacity: 0.88,
        lineHex: isDarkMode ? '#2D1804' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.32 : 0.42,
        glowHex: '#FBBF24',
        glowOpacity: isDarkMode ? 0.2 : 0.14,
        thickness: 21,
        hasGlow: true,
      };
    case 'drift':
      return {
        fillHex: isDarkMode ? '#FB7185' : '#E11D48',
        baseOpacity: 0.86,
        lineHex: isDarkMode ? '#300812' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.32 : 0.42,
        glowHex: '#FB7185',
        glowOpacity: isDarkMode ? 0.18 : 0.12,
        thickness: 21,
        hasGlow: true,
      };
    case 'rest':
      return {
        fillHex: isDarkMode ? '#94A3B8' : '#64748B',
        baseOpacity: isDarkMode ? 0.46 : 0.38,
        lineHex: isDarkMode ? '#E2E8F0' : '#FFFFFF',
        lineOpacity: isDarkMode ? 0.3 : 0.42,
        glowHex: '#94A3B8',
        glowOpacity: 0,
        thickness: 18,
        hasGlow: false,
      };
    case 'unlogged':
      return {
        fillHex: isDarkMode ? '#64748B' : '#94A3B8',
        baseOpacity: isDarkMode ? 0.22 : 0.2,
        lineHex: isDarkMode ? '#CBD5E1' : '#475569',
        lineOpacity: isDarkMode ? 0.22 : 0.24,
        glowHex: '#64748B',
        glowOpacity: 0,
        thickness: 16,
        hasGlow: false,
      };
    case 'idle':
    default:
      return {
        fillHex: isDarkMode ? '#94A3B8' : '#1E1B35',
        baseOpacity: isDarkMode ? 0.12 : 0.08,
        lineHex: isDarkMode ? '#FFFFFF' : '#1E1B35',
        lineOpacity: isDarkMode ? 0.14 : 0.12,
        glowHex: '#94A3B8',
        glowOpacity: 0,
        thickness: 24,
        hasGlow: false,
      };
  }
}

const ORBIT_SIZE = 36;
const ORBIT_RADIUS = 14.5;
const ORBIT_CIRCUMFERENCE = 2 * Math.PI * ORBIT_RADIUS;

const OrbitalTaskGlyph: React.FC<{
  slot: WheelChronSlot;
  todo: any;
  livePulse: SharedValue<number>;
  palette: SpongyPalette;
  isDarkMode: boolean;
  isArabic: boolean;
  width: number;
}> = React.memo(({ slot, todo, livePulse, palette, isDarkMode, isArabic, width }) => {
  const taskStatus = slot.taskStatus || todo?.status || 'not_started';
  const isRunning = taskStatus === 'in_progress';
  const isPaused = taskStatus === 'paused';
  const isPlanned = !isRunning && !isPaused;
  const now = useSharedSecondTick(isRunning);

  const dur = typeof todo?.timerDuration === 'number' && todo.timerDuration > 0 ? todo.timerDuration : 0;
  const isCountDown = dur > 0 && todo?.timerDirection !== 'up';

  let progress = slot.taskTimelineModel?.progress ?? 0;
  let readout = slot.secondaryTokenText || '';

  if (isRunning && typeof todo?.timerStartTime === 'number') {
    const elapsed = Math.max(0, now - todo.timerStartTime);
    if (isCountDown) {
      progress = Math.max(0, Math.min(1, elapsed / dur));
      readout = formatLiveClock(Math.max(0, dur - elapsed));
    } else {
      progress = 0.35;
      readout = formatLiveClock(elapsed);
    }
  } else if (isPaused && isCountDown) {
    const left = typeof todo?.timeLeftAtPause === 'number' ? todo.timeLeftAtPause : dur;
    progress = Math.max(0, Math.min(1, (dur - left) / dur));
  }

  const greenHex = isDarkMode ? '#4ADE80' : '#16A34A';
  const slateHex = isDarkMode ? '#94A3B8' : '#64748B';
  const symbolName = isPaused
    ? 'pause'
    : isPlanned
    ? slot.taskSymbol || 'play-outline'
    : slot.taskSymbol || 'flash';
  const iconColor = isPaused
    ? isDarkMode
      ? '#CBD5E1'
      : '#475569'
    : greenHex;

  const glowStyle = useAnimatedStyle(() => ({
    opacity: isRunning ? 0.18 + livePulse.value * 0.24 : 0,
    transform: [{ scale: isRunning ? 0.94 + livePulse.value * 0.18 : 0.9 }],
  }));

  const statusText = isRunning
    ? isArabic
      ? 'نشط'
      : 'LIVE'
    : isPaused
    ? isArabic
      ? 'متوقف'
      : 'PAUSED'
    : isArabic
    ? 'مخطط'
    : 'PLANNED';

  const statusColor = isRunning
    ? greenHex
    : isPaused
    ? slateHex
    : isDarkMode
    ? '#86EFAC'
    : '#16A34A';

  const workedDash = Math.max(isRunning ? 0.04 : 0, Math.min(1, progress)) * ORBIT_CIRCUMFERENCE;
  const pausedSpan = Math.max(0.18, Math.min(0.82, 1 - progress)) * ORBIT_CIRCUMFERENCE;
  const pausedRotation = -90 + progress * 360;

  return (
    <View
      style={[
        styles.orbitalWrap,
        { width },
        isArabic && styles.orbitalWrapRtl,
      ]}
    >
      <View style={styles.orbitalRingBox}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.orbitalHalo,
            { backgroundColor: greenHex },
            glowStyle,
          ]}
        />
        <Svg width={ORBIT_SIZE} height={ORBIT_SIZE} viewBox={`0 0 ${ORBIT_SIZE} ${ORBIT_SIZE}`}>
          {isPlanned ? (
            <Circle
              cx={ORBIT_SIZE / 2}
              cy={ORBIT_SIZE / 2}
              r={ORBIT_RADIUS}
              fill={greenHex}
              fillOpacity={0.07}
              stroke={greenHex}
              strokeWidth={2}
              strokeDasharray="4 3"
            />
          ) : (
            <>
              <Circle
                cx={ORBIT_SIZE / 2}
                cy={ORBIT_SIZE / 2}
                r={ORBIT_RADIUS}
                fill={isDarkMode ? 'rgba(18,22,28,0.82)' : 'rgba(255,255,255,0.92)'}
                stroke={isPaused ? slateHex : greenHex}
                strokeOpacity={0.22}
                strokeWidth={2.5}
              />
              {workedDash > 0.5 && (
                <Circle
                  cx={ORBIT_SIZE / 2}
                  cy={ORBIT_SIZE / 2}
                  r={ORBIT_RADIUS}
                  fill="none"
                  stroke={greenHex}
                  strokeWidth={2.8}
                  strokeDasharray={`${ORBIT_CIRCUMFERENCE}`}
                  strokeDashoffset={ORBIT_CIRCUMFERENCE - workedDash}
                  strokeLinecap="butt"
                  transform={`rotate(-90 ${ORBIT_SIZE / 2} ${ORBIT_SIZE / 2})`}
                />
              )}
              {isPaused && (
                <Circle
                  cx={ORBIT_SIZE / 2}
                  cy={ORBIT_SIZE / 2}
                  r={ORBIT_RADIUS}
                  fill="none"
                  stroke={slateHex}
                  strokeWidth={2.6}
                  strokeDasharray={`${pausedSpan} ${ORBIT_CIRCUMFERENCE}`}
                  strokeLinecap="butt"
                  transform={`rotate(${pausedRotation} ${ORBIT_SIZE / 2} ${ORBIT_SIZE / 2})`}
                />
              )}
            </>
          )}
        </Svg>
        <View style={styles.orbitalIconCenter} pointerEvents="none">
          <Ionicons name={symbolName as any} size={13} color={iconColor} />
        </View>
        {isRunning && (
          <View
            pointerEvents="none"
            style={[
              styles.orbitalLiveDot,
              { backgroundColor: greenHex, borderColor: palette.ground },
            ]}
          />
        )}
      </View>

      <View
        style={[
          styles.orbitalTextCol,
          isArabic ? { alignItems: 'flex-end' } : { alignItems: 'flex-start' },
        ]}
      >
        <Text
          style={[
            styles.orbitalTitle,
            { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
          ]}
          numberOfLines={1}
        >
          {slot.primaryTokenText}
        </Text>
        <View style={[styles.orbitalMetaRow, isArabic && styles.orbitalWrapRtl]}>
          <Text style={[styles.orbitalStatus, { color: statusColor }]} numberOfLines={1}>
            {statusText}
          </Text>
          {readout ? (
            <Text style={[styles.orbitalReadout, { color: palette.inkMuted }]} numberOfLines={1}>
              {`· ${readout}`}
            </Text>
          ) : null}
          {slot.expectedEndLabel ? (
            <Text style={[styles.orbitalEta, { color: palette.inkMuted }]} numberOfLines={1}>
              {isArabic ? `← ${slot.expectedEndLabel}` : `→ ${slot.expectedEndLabel}`}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
});
OrbitalTaskGlyph.displayName = 'OrbitalTaskGlyph';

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
    const { cx, cy, rProgressRail, focalDeg, stepDeg, minVisibleDeg, maxVisibleDeg, isArabic } =
      geometry;

    const barProps = useAnimatedProps(() => {
      const r = rProgressRail + radialPulse.value;
      return {
        d: buildRailArcPath(cx, cy, r, maxVisibleDeg, minVisibleDeg, isArabic),
      };
    });

    const lineProps = useAnimatedProps(() => {
      const r = rProgressRail + radialPulse.value;
      const hourArcPx = ((stepDeg * Math.PI) / 180) * r;
      const startHourPos = position.value - (maxVisibleDeg - focalDeg) / stepDeg;
      const rawOffset = (startHourPos * hourArcPx) % RAIL_LINE_PERIOD;
      const dashOffset = rawOffset < 0 ? rawOffset + RAIL_LINE_PERIOD : rawOffset;
      return {
        d: buildRailArcPath(cx, cy, r, maxVisibleDeg, minVisibleDeg, isArabic),
        strokeDashoffset: dashOffset,
      };
    });

    const railScale = Math.min(1.08, Math.max(0.82, Math.min(geometry.width, 520) / 390));
    const barWidth = spec.thickness * railScale;
    const lineWidth = Math.max(7, barWidth * 0.52);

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
    const { cx, cy, rProgressRail, focalDeg, stepDeg, minVisibleDeg, maxVisibleDeg, isArabic } =
      geometry;

    const isLive = segment.state === 'focus_live';
    const isHollowPlanned = segment.state === 'focus_planned';
    const isPausedGap = segment.state === 'focus_paused';

    const railScale = Math.min(1.08, Math.max(0.82, Math.min(geometry.width, 520) / 390));
    const isDual = segment.laneCount >= 2;
    const laneW = 10.5 * railScale;
    const laneGap = 4 * railScale;
    const laneOffset = isDual
      ? segment.lane === 0
        ? -(laneW / 2 + laneGap / 2)
        : laneW / 2 + laneGap / 2
      : 0;
    const barWidth = isDual ? laneW : spec.thickness * railScale;
    const halfBar = barWidth / 2;
    const cornerRadius = isDual ? 4.5 : 6;
    const lineWidth = Math.max(4, barWidth * 0.44);
    const borderStroke = isDual ? 1.5 : 1.8;
    const MIN_CAPSULE_ARC_PX = 10;
    const baseRoundStart = segment.roundStart !== false;
    const baseRoundEnd = segment.roundEnd !== false;

    const resolveCapsuleRange = (posVal: number, r: number) => {
      'worklet';
      const startDegRaw = focalDeg - (segment.startHourPos - posVal) * stepDeg;
      const endDegRaw = focalDeg - (segment.endHourPos - posVal) * stepDeg;
      const rawSpanDeg = startDegRaw - endDegRaw;
      const rawArcPx = (rawSpanDeg * Math.PI / 180) * r;

      let sDeg = startDegRaw;
      let eDeg = endDegRaw;
      // Minimum visual pill guard: prevent ultra-short live slices (e.g. 10s-2m)
      // from collapsing into sharp corners or a jagged sliver
      if (rawSpanDeg > 0 && rawArcPx < MIN_CAPSULE_ARC_PX && (baseRoundStart || baseRoundEnd)) {
        const minDeg = (MIN_CAPSULE_ARC_PX / r) * (180 / Math.PI);
        if (baseRoundStart && baseRoundEnd) {
          const mid = (startDegRaw + endDegRaw) / 2;
          sDeg = mid + minDeg / 2;
          eDeg = mid - minDeg / 2;
        } else if (baseRoundStart) {
          sDeg = startDegRaw;
          eDeg = Math.min(endDegRaw, startDegRaw - minDeg);
        } else {
          eDeg = endDegRaw;
          sDeg = Math.max(startDegRaw, endDegRaw + minDeg);
        }
      }

      const clippedStart = sDeg > maxVisibleDeg;
      const clippedEnd = eDeg < minVisibleDeg;
      const clampedStartDeg = Math.min(maxVisibleDeg, sDeg);
      const clampedEndDeg = Math.max(minVisibleDeg, eDeg);
      return {
        clampedStartDeg,
        clampedEndDeg,
        effRoundStart: baseRoundStart && !clippedStart,
        effRoundEnd: baseRoundEnd && !clippedEnd,
        arcPx: ((clampedStartDeg - clampedEndDeg) * Math.PI / 180) * r,
      };
    };

    const glowProps = useAnimatedProps(() => {
      const r = rProgressRail + laneOffset + radialPulse.value;
      const range = resolveCapsuleRange(position.value, r);
      if (range.clampedStartDeg - range.clampedEndDeg <= 0.01) {
        return { d: 'M 0 0', fillOpacity: 0 };
      }
      const glowPad = isDual ? 2.5 : 4;
      const pulseBoost = isLive ? livePulse.value * 0.14 : 0;
      return {
        d: buildRoundedArcCapsulePath(
          cx,
          cy,
          r - halfBar - glowPad,
          r + halfBar + glowPad,
          range.clampedStartDeg,
          range.clampedEndDeg,
          cornerRadius + glowPad * 0.6,
          range.effRoundStart,
          range.effRoundEnd,
          isArabic
        ),
        fillOpacity: Math.min(1, (spec.glowOpacity + pulseBoost) * 0.65 * dimFactor),
      };
    });

    const barProps = useAnimatedProps(() => {
      const r = rProgressRail + laneOffset + radialPulse.value;
      const range = resolveCapsuleRange(position.value, r);
      if (range.clampedStartDeg - range.clampedEndDeg <= 0.01) {
        return { d: 'M 0 0', fillOpacity: 0, strokeOpacity: 0 };
      }
      const inset = isHollowPlanned ? borderStroke / 2 : 0;
      const d = buildRoundedArcCapsulePath(
        cx,
        cy,
        r - halfBar + inset,
        r + halfBar - inset,
        range.clampedStartDeg,
        range.clampedEndDeg,
        Math.max(2, cornerRadius - inset * 0.5),
        range.effRoundStart,
        range.effRoundEnd,
        isArabic
      );
      if (isHollowPlanned) {
        return {
          d,
          fillOpacity: 0.08 * dimFactor,
          strokeOpacity: 0.92 * dimFactor,
        };
      }
      const pulseBoost = isLive ? livePulse.value * 0.1 : 0;
      return {
        d,
        fillOpacity: Math.min(1, (spec.baseOpacity + pulseBoost) * dimFactor),
        strokeOpacity: 0,
      };
    });

    const lineProps = useAnimatedProps(() => {
      const r = rProgressRail + laneOffset + radialPulse.value;
      const range = resolveCapsuleRange(position.value, r);
      // Skip inner dash texture on very short pills so dashes never poke past rounded corners
      if (isHollowPlanned || range.arcPx < 18) {
        return { d: 'M 0 0', strokeOpacity: 0, strokeDashoffset: 0 };
      }
      const padDegStart = range.effRoundStart ? ((cornerRadius + 2) / r) * (180 / Math.PI) : 0;
      const padDegEnd = range.effRoundEnd ? ((cornerRadius + 2) / r) * (180 / Math.PI) : 0;
      const ls = range.clampedStartDeg - padDegStart;
      const le = range.clampedEndDeg + padDegEnd;
      if (ls - le <= 0.05) {
        return { d: 'M 0 0', strokeOpacity: 0, strokeDashoffset: 0 };
      }
      const hourArcPx = ((stepDeg * Math.PI) / 180) * r;
      const clampedStartHourPos = position.value - (ls - focalDeg) / stepDeg;
      const rawOffset = (clampedStartHourPos * hourArcPx) % RAIL_LINE_PERIOD;
      const dashOffset = rawOffset < 0 ? rawOffset + RAIL_LINE_PERIOD : rawOffset;
      return {
        d: buildRailArcPath(cx, cy, r, ls, le, isArabic),
        strokeOpacity: Math.min(1, spec.lineOpacity * dimFactor),
        strokeDashoffset: dashOffset,
      };
    });

    return (
      <>
        {spec.hasGlow && !isHollowPlanned && !isPausedGap && (
          <AnimatedPath
            animatedProps={glowProps}
            fill={`url(#${glowGradId})`}
            stroke="none"
          />
        )}
        <AnimatedPath
          animatedProps={barProps}
          fill={`url(#${barGradId})`}
          stroke={isHollowPlanned ? `url(#${barGradId})` : 'none'}
          strokeWidth={isHollowPlanned ? borderStroke : 0}
          strokeLinejoin="round"
        />
        {!isHollowPlanned && (
          <AnimatedPath
            animatedProps={lineProps}
            fill="none"
            stroke={`url(#${lineGradId})`}
            strokeWidth={lineWidth}
            strokeLinecap="butt"
            strokeDasharray={RAIL_LINE_DASHARRAY}
          />
        )}
      </>
    );
  }
);
ContinuousRailSegment.displayName = 'ContinuousRailSegment';

interface NowPlayheadProps {
  nowHourPos: number;
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  geometry: WheelGeometry;
  color: string;
}

const NowPlayhead: React.FC<NowPlayheadProps> = React.memo(
  ({ nowHourPos, position, radialPulse, geometry, color }) => {
    const {
      cx,
      cy,
      rTicks,
      rProgressRail,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      fadeStartLowDeg,
      fadeStartHighDeg,
      isArabic,
    } = geometry;

    const lineProps = useAnimatedProps(() => {
      const deg = focalDeg - (nowHourPos - position.value) * stepDeg;
      const alpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      if (alpha <= 0.01) return { d: 'M 0 0', strokeOpacity: 0 };
      const p1 = polarPoint(cx, cy, rTicks - 6 + radialPulse.value, deg, isArabic);
      const p2 = polarPoint(cx, cy, rProgressRail + 18 + radialPulse.value, deg, isArabic);
      return {
        d: `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
        strokeOpacity: alpha,
      };
    });

    const dotProps = useAnimatedProps(() => {
      const deg = focalDeg - (nowHourPos - position.value) * stepDeg;
      const alpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const p = polarPoint(cx, cy, rProgressRail + 18 + radialPulse.value, deg, isArabic);
      return {
        cx: p.x,
        cy: p.y,
        opacity: alpha,
      };
    });

    return (
      <>
        <AnimatedPath
          animatedProps={lineProps}
          fill="none"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        <AnimatedCircle animatedProps={dotProps} r={4} fill={color} />
      </>
    );
  }
);
NowPlayhead.displayName = 'NowPlayhead';

interface HourTickMarkProps {
  hourPos: number;
  hourLabel: string;
  isNowHour: boolean;
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  geometry: WheelGeometry;
  majorColor: string;
  minorColor: string;
  labelColor: string;
  drawSubTicks: boolean;
}

const HourTickMark: React.FC<HourTickMarkProps> = React.memo(
  ({
    hourPos,
    hourLabel,
    isNowHour,
    position,
    radialPulse,
    geometry,
    majorColor,
    minorColor,
    labelColor,
    drawSubTicks,
  }) => {
    const {
      cx,
      cy,
      rTicks,
      rLabels,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      fadeStartLowDeg,
      fadeStartHighDeg,
      isArabic,
    } = geometry;

    const tickStyle = useAnimatedStyle(() => {
      const d = hourPos - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const len = 18;
      const p = polarPoint(cx, cy, rTicks - len / 2 + radialPulse.value, deg, isArabic);
      const rot = isArabic ? -deg : deg;
      return {
        opacity: edgeAlpha * (isNowHour ? 0.92 : 0.62),
        transform: [
          { translateX: p.x - len / 2 },
          { translateY: p.y - 0.95 },
          { rotate: `${rot}deg` },
        ],
      };
    });

    const labelStyle = useAnimatedStyle(() => {
      const d = hourPos - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const p = polarPoint(cx, cy, rLabels + radialPulse.value, deg, isArabic);
      const rot = isArabic ? -deg : deg;
      return {
        opacity: edgeAlpha * (isNowHour ? 0.85 : 0.68),
        transform: [
          { translateX: p.x - 24 },
          { translateY: p.y - 9 },
          { rotate: `${rot}deg` },
        ],
      };
    });

    return (
      <>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.majorTick,
            { backgroundColor: majorColor, width: 18, height: 1.9 },
            tickStyle,
          ]}
        />
        {drawSubTicks &&
          SUB_TICK_FRACTIONS.map((fraction) => (
            <CrownSubTick
              key={fraction}
              hourPos={hourPos + fraction}
              fraction={fraction}
              position={position}
              radialPulse={radialPulse}
              geometry={geometry}
              color={minorColor}
            />
          ))}
        <Animated.View pointerEvents="none" style={[styles.hourLabelWrap, labelStyle]}>
          <Text numberOfLines={1} style={[styles.radialLabel, { color: labelColor }]}>
            {hourLabel}
          </Text>
        </Animated.View>
      </>
    );
  }
);
HourTickMark.displayName = 'HourTickMark';

interface CrownSubTickProps {
  hourPos: number;
  fraction: number;
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  geometry: WheelGeometry;
  color: string;
}

const CrownSubTick: React.FC<CrownSubTickProps> = React.memo(
  ({ hourPos, fraction, position, radialPulse, geometry, color }) => {
    const isMid = fraction === 0.5;
    const length = isMid ? 12 : 8;
    const thickness = isMid ? 1.25 : 1;
    const baseOpacity = isMid ? 0.45 : 0.3;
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
      const d = hourPos - position.value;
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
        opacity: edgeAlpha * baseOpacity,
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

interface OuterActionBeadProps {
  hourPos: number;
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
    hourPos,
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
      rActionOrbit,
      focalDeg,
      stepDeg,
      minVisibleDeg,
      maxVisibleDeg,
      fadeStartLowDeg,
      fadeStartHighDeg,
      isArabic,
    } = geometry;

    const beadStyle = useAnimatedStyle(() => {
      const d = hourPos - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const p = polarPoint(cx, cy, rActionOrbit + radialPulse.value, deg, isArabic);
      return {
        opacity: edgeAlpha * 0.92 * dimFactor,
        transform: [{ translateX: p.x - 10 }, { translateY: p.y - 10 }],
      };
    });

    return (
      <Animated.View style={[styles.actionBeadWrap, beadStyle]}>
        <Pressable
          onPress={onPress}
          hitSlop={8}
          style={[
            styles.actionBead,
            {
              backgroundColor: isDarkMode ? '#141621' : '#FFFFFF',
              borderColor: accent,
              shadowColor: accent,
            },
          ]}
        >
          <Ionicons name={primary.icon as any} size={10} color={accent} />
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

interface WheelSlotNodeProps {
  slot: WheelChronSlot;
  position: SharedValue<number>;
  radialPulse: SharedValue<number>;
  livePulse: SharedValue<number>;
  geometry: WheelGeometry;
  palette: SpongyPalette;
  isDarkMode: boolean;
  isDimmed: boolean;
  onPress: () => void;
  onRunTask?: (todo: any) => void;
  onPauseTask?: (todo: any) => void;
  onCompleteTask?: (todo: any) => void;
  onCycleActiveTask?: () => void;
}

const WheelSlotNode: React.FC<WheelSlotNodeProps> = React.memo(
  ({
    slot,
    position,
    radialPulse,
    livePulse,
    geometry,
    palette,
    isDarkMode,
    isDimmed,
    onPress,
    onRunTask,
    onPauseTask,
  }) => {
    const {
      cx,
      cy,
      rTicks,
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
    const isOrbitalTask =
      slot.tokenVariant === 'planned_pill' ||
      (slot.tokenVariant === 'live_timer' &&
        Boolean(slot.runningTodo || (slot.todo && slot.taskStatus === 'paused')));
    const orbitalW = Math.min(184, Math.max(146, Math.round(geometry.width * 0.44)));
    const orbitalH = 44;
    const trueHourPos = slot.hourPos;
    const cardHourPos = slot.displayHourPos;

    // Anchor pin on the exact real-time tick for non-free items
    const pinStyle = useAnimatedStyle(() => {
      const d = trueHourPos - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const p = polarPoint(cx, cy, rTicks - 4 + radialPulse.value, deg, isArabic);
      return {
        opacity: edgeAlpha * dimFactor,
        transform: [{ translateX: p.x - 3.5 }, { translateY: p.y - 3.5 }],
      };
    });

    const tokenStyle = useAnimatedStyle(() => {
      const d = cardHourPos - position.value;
      const deg = focalDeg - d * stepDeg;
      const edgeAlpha = computeEdgeAlpha(
        deg,
        minVisibleDeg,
        fadeStartLowDeg,
        fadeStartHighDeg,
        maxVisibleDeg
      );
      const dist = Math.abs(d);
      const focus = Math.max(0, 1 - dist * 0.34);
      const p = polarPoint(cx, cy, rTokens + radialPulse.value, deg, isArabic);
      const rot = isArabic ? -deg : deg;
      return {
        opacity: edgeAlpha * Math.max(0.24, focus) * dimFactor,
        transform: isOrbitalTask
          ? [
              { translateX: isArabic ? p.x - (orbitalW - 18) : p.x - 18 },
              { translateY: p.y - orbitalH / 2 },
              { rotate: `${rot}deg` },
              { scale: 0.92 + Math.max(0, 1 - dist * 0.45) * 0.08 },
            ]
          : [
              { translateX: p.x - 59 },
              { translateY: p.y - 22 },
              { rotate: `${rot}deg` },
              { scale: 0.88 + Math.max(0, 1 - dist * 0.5) * 0.12 },
            ],
      };
    });

    const renderToken = () => {
      if (slot.tokenVariant === 'unlogged_pill') {
        return (
          <View
            style={[
              styles.unloggedPill,
              {
                borderColor: isDarkMode ? 'rgba(148,163,184,0.34)' : 'rgba(100,116,139,0.34)',
                backgroundColor: isDarkMode ? 'rgba(148,163,184,0.08)' : 'rgba(100,116,139,0.08)',
              },
            ]}
          >
            <Text
              style={[styles.unloggedText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}
              numberOfLines={1}
            >
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (slot.tokenVariant === 'prayer_event') {
        return (
          <View
            style={[
              styles.prayerEventChip,
              {
                backgroundColor: isDarkMode ? 'rgba(24,25,34,0.92)' : 'rgba(255,255,255,0.96)',
                borderColor: isDarkMode ? 'rgba(219,212,253,0.48)' : 'rgba(108,56,233,0.34)',
              },
            ]}
          >
            <Text style={styles.prayerEmoji}>{slot.emoji || '🕌'}</Text>
            <Text
              style={[styles.prayerEventTitle, { color: palette.ink }]}
              numberOfLines={1}
            >
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (slot.tokenVariant === 'activity_chip') {
        const isFuzzyChip = Boolean(slot.log?.isFuzzyDuration);
        const chipAccent =
          slot.kind === 'reactive'
            ? isDarkMode
              ? '#FBBF24'
              : '#D97706'
            : accent;
        return (
          <View
            style={[
              styles.activityChip,
              {
                backgroundColor: isDarkMode ? 'rgba(24,25,34,0.88)' : 'rgba(255,255,255,0.94)',
                borderColor: isFuzzyChip ? palette.border : chipAccent,
                borderStyle: isFuzzyChip ? 'dashed' : 'solid',
              },
            ]}
          >
            <View
              style={[
                styles.activityDot,
                { backgroundColor: isFuzzyChip ? palette.inkMuted : chipAccent },
              ]}
            />
            <Text
              style={[
                styles.activityTitle,
                { color: isFuzzyChip ? palette.inkMuted : palette.ink },
              ]}
              numberOfLines={1}
            >
              {slot.primaryTokenText}
            </Text>
            {slot.secondaryTokenText ? (
              <Text
                style={[
                  styles.activityDur,
                  { color: isFuzzyChip ? palette.inkMuted : chipAccent },
                ]}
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
              { borderColor: palette.rose, backgroundColor: palette.roseTint },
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
          <View style={[styles.solidPill, { backgroundColor: palette.lavender }]}>
            <Text style={[styles.solidPillText, { color: palette.onLavender }]} numberOfLines={1}>
              {slot.primaryTokenText}
            </Text>
          </View>
        );
      }

      if (isOrbitalTask) {
        const taskDoc = slot.runningTodo || slot.todo;
        return (
          <OrbitalTaskGlyph
            slot={slot}
            todo={taskDoc}
            livePulse={livePulse}
            palette={palette}
            isDarkMode={isDarkMode}
            isArabic={isArabic}
            width={orbitalW}
          />
        );
      }

      if (slot.tokenVariant === 'live_timer') {
        return (
          <View style={[styles.livePill, { backgroundColor: accent, shadowColor: accent }]}>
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

      return null;
    };

    const pinColor =
      slot.taskStatus === 'paused'
        ? isDarkMode
          ? '#94A3B8'
          : '#64748B'
        : slot.taskStatus === 'in_progress'
        ? isDarkMode
          ? '#4ADE80'
          : '#16A34A'
        : slot.kind === 'reactive'
        ? isDarkMode
          ? '#FBBF24'
          : '#D97706'
        : slot.kind === 'unlogged'
        ? isDarkMode
          ? '#64748B'
          : '#94A3B8'
        : slot.log?.isFuzzyDuration
        ? palette.inkMuted
        : accent;

    return (
      <>
        {slot.actionMarkers && slot.actionMarkers.length > 0 && (
          <OuterActionBead
            hourPos={trueHourPos}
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
        {!slot.isNow && (
          <Animated.View
            pointerEvents="none"
            style={[styles.anchorPin, { backgroundColor: pinColor }, pinStyle]}
          />
        )}
        <Animated.View
          style={[
            styles.tokenWrap,
            isOrbitalTask && { width: orbitalW, height: orbitalH },
            tokenStyle,
          ]}
        >
          <Pressable
            onPress={onPress}
            onLongPress={
              isOrbitalTask
                ? () => {
                    const taskDoc = slot.runningTodo || slot.todo;
                    if (!taskDoc) return;
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                    if (taskDoc.status === 'in_progress') {
                      onPauseTask?.(taskDoc);
                    } else {
                      onRunTask?.(taskDoc);
                    }
                  }
                : undefined
            }
            delayLongPress={320}
            hitSlop={8}
            style={[
              styles.tokenPress,
              isOrbitalTask && { width: orbitalW, height: orbitalH },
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
  startHour,
  endHour,
  nowHourPos,
  targetHourPos,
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
  const isFocused = useIsFocused();
  const palette = getSpongyPalette(isDarkMode);
  const rawGradPrefix = useId();
  const gradPrefix = rawGradPrefix.replace(/[^a-zA-Z0-9_-]/g, '');

  const totalHours = Math.max(1, endHour - startHour);
  const clampedInitial = Math.max(0, Math.min(totalHours, targetHourPos));
  const [windowCenterHour, setWindowCenterHour] = React.useState(clampedInitial);

  const position = useSharedValue(clampedInitial);
  const startPos = useSharedValue(0);
  const lastHourTick = useSharedValue(Math.round(clampedInitial * 2));
  const lastSlotIdx = useSharedValue(Math.max(0, targetIndex));
  const radialPulse = useSharedValue(0);
  const livePulse = useSharedValue(0);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hostRef = useRef<React.ComponentRef<typeof View> | null>(null);

  const slotHoursRef = useRef<number[]>([]);
  slotHoursRef.current = slots.map((s) => s.hourPos);

  const hasLiveFocus = railSegments.some((s) => s.state === 'focus_live');
  useEffect(() => {
    if (hasLiveFocus && isFocused) {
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
  }, [hasLiveFocus, isFocused, livePulse]);

  const notifyPosition = (hp: number) => {
    setWindowCenterHour((prev) => (Math.abs(prev - hp) >= 0.5 ? hp : prev));
    const arr = slotHoursRef.current;
    if (arr.length === 0) return;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < arr.length; i++) {
      const diff = Math.abs(arr[i] - hp);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx !== lastSlotIdx.value) {
      lastSlotIdx.value = bestIdx;
      Haptics.selectionAsync().catch(() => {});
      onFocusIndexChange(bestIdx);
    }
  };

  useAnimatedReaction(
    () => Math.round(Math.max(0, Math.min(totalHours, position.value)) * 2),
    (halfHour, prev) => {
      if (prev !== null && halfHour !== prev && halfHour !== lastHourTick.value) {
        lastHourTick.value = halfHour;
        runOnJS(notifyPosition)(halfHour / 2);
      }
    },
    [totalHours]
  );

  const targetHourRef = useRef(targetHourPos);
  const targetIndexRef = useRef(targetIndex);
  const prevStartHourRef = useRef(startHour);
  targetHourRef.current = targetHourPos;
  targetIndexRef.current = targetIndex;

  // Preserve absolute clock hour when startHour shifts (e.g. session.startedAt arrives at 4 AM)
  useEffect(() => {
    if (prevStartHourRef.current !== startHour) {
      const delta = prevStartHourRef.current - startHour;
      prevStartHourRef.current = startHour;
      const nextPos = Math.max(0, Math.min(totalHours, position.value + delta));
      position.set(nextPos);
      setWindowCenterHour(nextPos);
    }
  }, [startHour, totalHours, position]);

  // Programmatic spin-to-time (day change, NOW jump, or receipt focus)
  useEffect(() => {
    const safeTarget = Math.max(0, Math.min(totalHours, targetHourRef.current));
    const safeIdx = Math.max(0, targetIndexRef.current);
    lastHourTick.set(Math.round(safeTarget * 2));
    lastSlotIdx.set(safeIdx);
    setWindowCenterHour(safeTarget);
    position.set(withSpring(safeTarget, SNAP_SPRING));
    onFocusIndexChange(safeIdx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinNonce, dayReloadKey]);

  // Tactile radial pulse when switching days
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
      const step = Math.max(-0.6, Math.min(0.6, delta / 160));
      const next = Math.max(0, Math.min(totalHours, position.value + step));
      position.value = next;
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = setTimeout(() => {
        position.value = withSpring(Math.round(position.value * 2) / 2, SNAP_SPRING);
      }, 120);
    };

    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      node.removeEventListener('wheel', handleWheel);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    };
  }, [totalHours, position]);

  const snapNearSlotOrHalf = (rawHp: number) => {
    'worklet';
    return Math.max(0, Math.min(totalHours, Math.round(rawHp * 4) / 4));
  };

  const panGesture = Gesture.Pan()
    .activeOffsetY([-6, 6])
    .failOffsetX([-20, 20])
    .onBegin(() => {
      cancelAnimation(position);
      startPos.set(position.value);
      if (onDragStart) runOnJS(onDragStart)();
    })
    .onUpdate((e) => {
      const rawDelta = -e.translationY / DRAG_PX_PER_HOUR;
      const next = startPos.value + rawDelta;
      if (next < 0) {
        position.set(next * 0.25);
      } else if (next > totalHours) {
        position.set(totalHours + (next - totalHours) * 0.25);
      } else {
        position.set(next);
      }
    })
    .onEnd((e) => {
      const velocityHours = -e.velocityY / DRAG_PX_PER_HOUR;
      if (Math.abs(velocityHours) > 1.2) {
        position.set(
          withDecay(
            {
              velocity: velocityHours * 0.36,
              deceleration: 0.992,
              clamp: [0, totalHours],
            },
            (finished) => {
              if (finished) {
                position.set(withSpring(snapNearSlotOrHalf(position.value), SNAP_SPRING));
              }
            }
          )
        );
      } else {
        const projected = snapNearSlotOrHalf(position.value + velocityHours * 0.1);
        position.set(withSpring(projected, SNAP_SPRING));
      }
    });

  const guideStroke = isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(30,27,53,0.07)';
  const innerGuideStroke = isDarkMode ? 'rgba(219,212,253,0.07)' : 'rgba(108,56,233,0.08)';
  const majorTickColor = isDarkMode ? 'rgba(255,255,255,0.72)' : 'rgba(30,27,53,0.68)';
  const minorTickColor = isDarkMode ? 'rgba(255,255,255,0.36)' : 'rgba(30,27,53,0.28)';
  const nowNeedleColor = isDarkMode ? '#4ADE80' : '#16A34A';

  const yTop =
    geometry.cy - geometry.rProgressRail * Math.sin((geometry.maxVisibleDeg * Math.PI) / 180);
  const yFadeHigh =
    geometry.cy - geometry.rProgressRail * Math.sin((geometry.fadeStartHighDeg * Math.PI) / 180);
  const yFadeLow =
    geometry.cy - geometry.rProgressRail * Math.sin((geometry.fadeStartLowDeg * Math.PI) / 180);
  const yBottom =
    geometry.cy - geometry.rProgressRail * Math.sin((geometry.minVisibleDeg * Math.PI) / 180);
  const ySpan = Math.max(1, yBottom - yTop);
  const stopHigh = Math.max(0.01, Math.min(0.49, (yFadeHigh - yTop) / ySpan));
  const stopLow = Math.max(0.51, Math.min(0.99, (yFadeLow - yTop) / ySpan));
  const idleRailSpec = railSpecForState('idle', isDarkMode);

  // Uniform true-clock hours around the viewport
  const visibleHours = useMemo(() => {
    const arr: number[] = [];
    for (let h = startHour - 1; h <= endHour + 1; h++) {
      const hp = h - startHour;
      if (Math.abs(hp - windowCenterHour) <= 4.5) {
        arr.push(h);
      }
    }
    return arr;
  }, [startHour, endHour, windowCenterHour]);

  return (
    <GestureDetector gesture={panGesture}>
      <View
        ref={hostRef}
        style={[styles.canvas, { width: geometry.width, height: geometry.height }]}
        collapsable={false}
      >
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
              activeBotFilter !== null && !segment.bots.includes(activeBotFilter) ? 0.2 : 1;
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
          {nowHourPos !== null && (
            <NowPlayhead
              nowHourPos={nowHourPos}
              position={position}
              radialPulse={radialPulse}
              geometry={geometry}
              color={nowNeedleColor}
            />
          )}
        </Svg>

        {/* True Uniform Clock-Hour Ticks & Labels */}
        {visibleHours.map((hr) => {
          const hp = hr - startHour;
          const isNowHour = nowHourPos !== null && Math.floor(nowHourPos) === hp;
          return (
            <HourTickMark
              key={`hr_${hr}`}
              hourPos={hp}
              hourLabel={formatHourTickLabel(hr)}
              isNowHour={isNowHour}
              position={position}
              radialPulse={radialPulse}
              geometry={geometry}
              majorColor={majorTickColor}
              minorColor={minorTickColor}
              labelColor={isNowHour ? palette.ink : palette.inkMuted}
              drawSubTicks={hr <= endHour}
            />
          );
        })}

        {/* Event / Task / Note Nodes anchored to real clock time */}
        {slots.map((slot, index) => {
          if (Math.abs(slot.displayHourPos - windowCenterHour) > 4.6) return null;
          const isDimmed =
            activeBotFilter !== null && !slot.bots.includes(activeBotFilter);
          return (
            <WheelSlotNode
              key={slot.id}
              slot={slot}
              position={position}
              radialPulse={radialPulse}
              livePulse={livePulse}
              geometry={geometry}
              palette={palette}
              isDarkMode={isDarkMode}
              isDimmed={isDimmed}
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
    width: 18,
    height: 1.9,
    borderRadius: 1,
  },
  anchorPin: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  hourLabelWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 48,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radialLabel: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.3,
    fontVariant: ['tabular-nums'],
  },
  tokenWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 118,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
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
  prayerEventChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 116,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  prayerEmoji: {
    fontSize: 12,
    lineHeight: 15,
  },
  prayerEventTitle: {
    fontSize: 10,
    fontWeight: '700',
    flexShrink: 1,
  },
  activityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 116,
    paddingHorizontal: 9,
    paddingVertical: 5,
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
  stadiumText: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.5,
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
    width: 40,
    height: 40,
    borderRadius: 20,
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
  actionBeadWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 18,
  },
  actionBead: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.3,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.32,
    shadowRadius: 4,
    elevation: 3,
  },
  actionCountBadge: {
    position: 'absolute',
    top: -4,
    right: -5,
    minWidth: 13,
    height: 13,
    borderRadius: 6.5,
    borderWidth: 1,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCountText: {
    fontFamily: MONO_FONT,
    fontSize: 7,
    fontWeight: '900',
  },
  orbitalWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
  },
  orbitalWrapRtl: {
    flexDirection: 'row-reverse',
  },
  orbitalRingBox: {
    width: ORBIT_SIZE,
    height: ORBIT_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  orbitalHalo: {
    position: 'absolute',
    width: ORBIT_SIZE + 8,
    height: ORBIT_SIZE + 8,
    borderRadius: (ORBIT_SIZE + 8) / 2,
  },
  orbitalIconCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbitalLiveDot: {
    position: 'absolute',
    top: 1,
    right: 1,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  orbitalTextCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 1.5,
  },
  orbitalTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: -0.15,
  },
  orbitalMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  orbitalStatus: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 0.45,
  },
  orbitalReadout: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  orbitalEta: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    opacity: 0.82,
  },
});
