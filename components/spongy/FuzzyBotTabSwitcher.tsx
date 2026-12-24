import React, { useEffect, useMemo } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, {
  Defs,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAppFont } from '@/utils/globalFont';

export type HomeMode = 'spongy' | 'normal';

export const FUZZY_SWITCHER_WIDTH = 172;
export const FUZZY_STAGE_HEIGHT = 44;
export const FUZZY_LABEL_HEIGHT = 12;
export const FUZZY_SWITCHER_HEIGHT = FUZZY_STAGE_HEIGHT + FUZZY_LABEL_HEIGHT;
export const FUZZY_SWITCHER_TOP_OFFSET = 4;

const BOT_BOX_W = 58;
const BOT_BOX_H = 44;
const BOT_LOCAL_CX = BOT_BOX_W / 2;
const BOT_LOCAL_CY = BOT_BOX_H / 2;
const LEFT_CX = 44;
const RIGHT_CX = 128;
const BRIDGE_MID_X = (LEFT_CX + RIGHT_CX) / 2;
const PULSE_START_X = LEFT_CX + 18;
const PULSE_END_X = RIGHT_CX - 18;

interface Lobe {
  x: number;
  y: number;
  r: number;
}

interface FurTuft {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  opacity: number;
  width: number;
}

// Organic multi-lobed cloud puff matching the reference fuzzy bot silhouette
const LEFT_LOBES: Lobe[] = [
  { x: 0, y: -6.8, r: 9.8 },
  { x: -10.8, y: -4.2, r: 8.6 },
  { x: -15.6, y: 2.8, r: 8.0 },
  { x: -9.4, y: 8.6, r: 8.8 },
  { x: 1.4, y: 9.4, r: 8.4 },
  { x: 11.4, y: 6.6, r: 8.6 },
  { x: 15.2, y: -1.4, r: 8.2 },
  { x: 9.8, y: -6.4, r: 7.4 },
];

const RIGHT_LOBES: Lobe[] = [
  { x: 0.4, y: -6.6, r: 9.6 },
  { x: 10.6, y: -4.0, r: 8.6 },
  { x: 15.6, y: 2.6, r: 8.1 },
  { x: 9.2, y: 8.4, r: 8.8 },
  { x: -1.6, y: 9.2, r: 8.4 },
  { x: -11.2, y: 6.8, r: 8.5 },
  { x: -15.2, y: -1.2, r: 8.2 },
  { x: -9.6, y: -6.2, r: 7.4 },
];

// Local coordinates centered at (29, 22) inside a 58x44 box
const LEFT_CLOUD_PATH =
  'M 14.8 14.5 C 11.6 10.4 16.8 5.2 22.8 6.8 C 26.2 2.4 34.4 2.4 37.8 7.0 C 43.6 5.8 48.4 10.6 46.6 15.6 C 52.2 17.8 52.8 25.0 47.6 28.4 C 48.6 34.4 42.6 38.6 36.8 36.2 C 33.0 40.4 25.2 40.2 21.6 36.2 C 15.8 38.4 10.2 34.0 11.4 28.4 C 6.2 25.0 7.0 17.8 12.6 15.6 C 13.2 15.1 14.0 14.7 14.8 14.5 Z';

const RIGHT_CLOUD_PATH =
  'M 43.2 14.5 C 46.4 10.4 41.2 5.2 35.2 6.8 C 31.8 2.4 23.6 2.4 20.2 7.0 C 14.4 5.8 9.6 10.6 11.4 15.6 C 5.8 17.8 5.2 25.0 10.4 28.4 C 9.4 34.4 15.4 38.6 21.2 36.2 C 25.0 40.4 32.8 40.2 36.4 36.2 C 42.2 38.4 47.8 34.0 46.6 28.4 C 51.8 25.0 51.0 17.8 45.4 15.6 C 44.8 15.1 44.0 14.7 43.2 14.5 Z';

// Extends deep beneath both cloud inner edges so zero gap appears during spring scale
const BRIDGE_PATH =
  'M 56 15.2 C 72 19.0 100 19.0 116 15.2 L 116 29.2 C 100 25.4 72 25.4 56 29.2 Z';

const LEFT_CREASES = [
  'M 22.8 6.8 C 23.8 10.2 24.2 12.2 24.8 13.8',
  'M 37.8 7.0 C 36.6 10.4 36.0 12.4 35.2 14.2',
  'M 47.6 28.4 C 43.8 27.6 41.8 26.8 40.2 25.8',
  'M 36.8 36.2 C 35.2 33.2 34.4 31.4 33.6 29.8',
  'M 21.6 36.2 C 22.8 33.2 23.6 31.4 24.2 29.6',
  'M 11.4 28.4 C 14.8 27.4 16.8 26.6 18.4 25.6',
];

const RIGHT_CREASES = [
  'M 35.2 6.8 C 34.2 10.2 33.8 12.2 33.2 13.8',
  'M 20.2 7.0 C 21.4 10.4 22.0 12.4 22.8 14.2',
  'M 10.4 28.4 C 14.2 27.6 16.2 26.8 17.8 25.8',
  'M 21.2 36.2 C 22.8 33.2 23.6 31.4 24.4 29.8',
  'M 36.4 36.2 C 35.2 33.2 34.4 31.4 33.8 29.6',
  'M 46.6 28.4 C 43.2 27.4 41.2 26.6 39.6 25.6',
];

function seededNoise(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function buildFurTufts(lobes: Lobe[], seedBase: number): FurTuft[] {
  const tufts: FurTuft[] = [];
  for (let i = 0; i < lobes.length; i++) {
    const lobe = lobes[i];
    const lx = BOT_LOCAL_CX + lobe.x;
    const ly = BOT_LOCAL_CY + lobe.y;
    const steps = 11;
    for (let s = 0; s < steps; s++) {
      const seed = seedBase + i * 31 + s * 7;
      const angle = (s / steps) * Math.PI * 2 + (seededNoise(seed) - 0.5) * 0.3;
      const px = lx + Math.cos(angle) * (lobe.r - 0.35);
      const py = ly + Math.sin(angle) * (lobe.r - 0.35);

      let isInterior = false;
      for (let j = 0; j < lobes.length; j++) {
        if (i === j) continue;
        const dx = px - (BOT_LOCAL_CX + lobes[j].x);
        const dy = py - (BOT_LOCAL_CY + lobes[j].y);
        if (dx * dx + dy * dy < (lobes[j].r - 1.1) * (lobes[j].r - 1.1)) {
          isInterior = true;
          break;
        }
      }
      if (isInterior) continue;

      const len = 1.6 + seededNoise(seed + 13) * 1.9;
      const sway = (seededNoise(seed + 29) - 0.5) * 0.42;
      tufts.push({
        x1: px - Math.cos(angle) * 0.7,
        y1: py - Math.sin(angle) * 0.7,
        x2: px + Math.cos(angle + sway) * len,
        y2: py + Math.sin(angle + sway) * len,
        opacity: 0.48 + seededNoise(seed + 41) * 0.42,
        width: 0.95 + seededNoise(seed + 53) * 0.75,
      });
    }
  }
  return tufts;
}

const LEFT_FUR = buildFurTufts(LEFT_LOBES, 11);
const RIGHT_FUR = buildFurTufts(RIGHT_LOBES, 73);

interface PaletteColors {
  activeHi: string;
  activeMid: string;
  activeLow: string;
  inactiveHi: string;
  inactiveLow: string;
  furActive: string;
  furInactive: string;
  crease: string;
  rimActive: string;
  rimInactive: string;
  bridgeA: string;
  bridgeB: string;
  bridgeEdge: string;
  eye: string;
  eyeGloss: string;
  labelActive: string;
  labelInactive: string;
  pulseDot: string;
  shadowColor: string;
  shadowOpacity: number;
}

// The bridge deliberately runs a few px underneath both clouds so the spring
// bounce never opens a gap. Bot bodies must therefore stay fully opaque, or the
// hidden bridge end bleeds through as a bright patch on the inactive bot. The
// old 0.78 inactive opacity is baked into solid colors composited over the app
// background instead.
const INACTIVE_DIM = 0.78;
const PAGE_BG_DARK = '#060805';
const PAGE_BG_LIGHT = '#F3EBDD';

function dimmed(hex: string, bg: string, alpha: number = INACTIVE_DIM): string {
  const fg = hex.replace('#', '');
  const base = bg.replace('#', '');
  const mix = (offset: number) => {
    const f = parseInt(fg.slice(offset, offset + 2), 16);
    const b = parseInt(base.slice(offset, offset + 2), 16);
    return Math.round(f * alpha + b * (1 - alpha))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${mix(0)}${mix(2)}${mix(4)}`.toUpperCase();
}

function getSwitcherColors(mode: HomeMode, isDarkMode: boolean): PaletteColors {
  if (mode === 'normal') {
    const bg = isDarkMode ? PAGE_BG_DARK : PAGE_BG_LIGHT;
    return {
      activeHi: '#FFFFFF',
      activeMid: '#F6F1FF',
      activeLow: '#DFD2F6',
      inactiveHi: dimmed('#EFE5FC', bg),
      inactiveLow: dimmed('#D3BCEF', bg),
      furActive: '#FFFFFF',
      furInactive: dimmed('#EFE5FC', bg),
      crease: 'rgba(65, 22, 112, 0.16)',
      rimActive: 'rgba(24, 4, 43, 0.20)',
      rimInactive: 'rgba(24, 4, 43, 0.14)',
      bridgeA: '#F4ECFF',
      bridgeB: '#E2D0F8',
      bridgeEdge: 'rgba(24, 4, 43, 0.14)',
      eye: '#18042B',
      eyeGloss: 'rgba(255, 255, 255, 0.62)',
      labelActive: '#18042B',
      labelInactive: 'rgba(24, 4, 43, 0.56)',
      pulseDot: '#7E22CE',
      shadowColor: '#2E1065',
      shadowOpacity: 0.24,
    };
  }

  if (isDarkMode) {
    return {
      activeHi: '#FFFFFF',
      activeMid: '#F1EFF7',
      activeLow: '#D1CCE0',
      inactiveHi: dimmed('#DCD9E6', PAGE_BG_DARK),
      inactiveLow: dimmed('#A9A4BC', PAGE_BG_DARK),
      furActive: '#F8F7FC',
      furInactive: dimmed('#CBC7DA', PAGE_BG_DARK),
      crease: 'rgba(42, 37, 62, 0.20)',
      rimActive: 'rgba(255, 255, 255, 0.26)',
      rimInactive: 'rgba(255, 255, 255, 0.12)',
      bridgeA: '#ECEAF4',
      bridgeB: '#C3BFD4',
      bridgeEdge: 'rgba(255, 255, 255, 0.18)',
      eye: '#14131A',
      eyeGloss: 'rgba(255, 255, 255, 0.52)',
      labelActive: '#FFFFFF',
      labelInactive: 'rgba(255, 255, 255, 0.52)',
      pulseDot: '#C084FC',
      shadowColor: '#000000',
      shadowOpacity: 0.5,
    };
  }

  return {
    activeHi: '#FFFFFF',
    activeMid: '#F6F5FC',
    activeLow: '#DBD7EC',
    inactiveHi: dimmed('#ECEAF5', PAGE_BG_LIGHT),
    inactiveLow: dimmed('#CFCBE2', PAGE_BG_LIGHT),
    furActive: '#FFFFFF',
    furInactive: dimmed('#E8E5F2', PAGE_BG_LIGHT),
    crease: 'rgba(46, 36, 78, 0.15)',
    rimActive: 'rgba(30, 27, 53, 0.20)',
    rimInactive: 'rgba(30, 27, 53, 0.14)',
    bridgeA: '#F1EFFA',
    bridgeB: '#DCD8EC',
    bridgeEdge: 'rgba(30, 27, 53, 0.15)',
    eye: '#171522',
    eyeGloss: 'rgba(255, 255, 255, 0.65)',
    labelActive: '#1E1B35',
    labelInactive: 'rgba(30, 27, 53, 0.50)',
    pulseDot: '#6C38E9',
    shadowColor: '#1E1B35',
    shadowOpacity: 0.18,
  };
}

interface FuzzyBotFaceProps {
  side: 'left' | 'right';
  active: boolean;
  colors: PaletteColors;
}

const FuzzyBotBody: React.FC<FuzzyBotFaceProps> = React.memo(
  ({ side, active, colors }) => {
    const tufts = side === 'left' ? LEFT_FUR : RIGHT_FUR;
    const cloudPath = side === 'left' ? LEFT_CLOUD_PATH : RIGHT_CLOUD_PATH;
    const creases = side === 'left' ? LEFT_CREASES : RIGHT_CREASES;
    const gradId = side === 'left' ? 'fuzzLeftGrad' : 'fuzzRightGrad';

    return (
      <Svg
        width={BOT_BOX_W}
        height={BOT_BOX_H}
        viewBox={`0 0 ${BOT_BOX_W} ${BOT_BOX_H}`}
      >
        <Defs>
          <RadialGradient id={gradId} cx="42%" cy="28%" rx="62%" ry="68%">
            <Stop
              offset="0%"
              stopColor={active ? colors.activeHi : colors.inactiveHi}
            />
            <Stop
              offset="58%"
              stopColor={active ? colors.activeMid : colors.inactiveHi}
            />
            <Stop
              offset="100%"
              stopColor={active ? colors.activeLow : colors.inactiveLow}
            />
          </RadialGradient>
        </Defs>
        {tufts.map((tuft, idx) => (
          <Line
            key={`${side}-fur-${idx}`}
            x1={tuft.x1}
            y1={tuft.y1}
            x2={tuft.x2}
            y2={tuft.y2}
            stroke={active ? colors.furActive : colors.furInactive}
            strokeWidth={tuft.width}
            strokeLinecap="round"
            opacity={tuft.opacity}
          />
        ))}
        <Path
          d={cloudPath}
          fill={`url(#${gradId})`}
          stroke={active ? colors.rimActive : colors.rimInactive}
          strokeWidth={0.8}
        />
        {creases.map((d, idx) => (
          <Path
            key={`${side}-crease-${idx}`}
            d={d}
            fill="none"
            stroke={colors.crease}
            strokeWidth={1}
            strokeLinecap="round"
          />
        ))}
      </Svg>
    );
  }
);
FuzzyBotBody.displayName = 'FuzzyBotBody';

interface FuzzyBotTabSwitcherProps {
  mode: HomeMode;
  onChangeMode: (next: HomeMode) => void;
  isDarkMode: boolean;
  isArabic: boolean;
  swipeProgress?: SharedValue<number>;
  scrollOffsetY?: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
}

export const FuzzyBotTabSwitcher: React.FC<FuzzyBotTabSwitcherProps> = ({
  mode,
  onChangeMode,
  isDarkMode,
  isArabic,
  swipeProgress,
  scrollOffsetY,
  style,
}) => {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const topOffset = insets.top > 0 ? insets.top + FUZZY_SWITCHER_TOP_OFFSET : 8;

  const colors = useMemo(() => getSwitcherColors(mode, isDarkMode), [isDarkMode, mode]);
  const fontBold = getAppFont('bold', isArabic);
  const fontMedium = getAppFont('medium', isArabic);

  // Side order mirrors LiquidTabPager (RTL places Spongy on the right)
  const leftMode: HomeMode = isArabic ? 'normal' : 'spongy';
  const rightMode: HomeMode = isArabic ? 'spongy' : 'normal';
  const isLeftActive = mode === leftMode;
  const isRightActive = mode === rightMode;

  const leftActiveAnim = useSharedValue(isLeftActive ? 1 : 0);
  const rightActiveAnim = useSharedValue(isRightActive ? 1 : 0);
  const leftBounce = useSharedValue(1);
  const rightBounce = useSharedValue(1);
  const blinkLeft = useSharedValue(1);
  const blinkRight = useSharedValue(1);
  const pulseX = useSharedValue(isLeftActive ? PULSE_START_X : PULSE_END_X);
  const pulseOpacity = useSharedValue(0);

  useEffect(() => {
    const springCfg = { damping: 14, stiffness: 240, mass: 0.65 };
    leftActiveAnim.value = withSpring(isLeftActive ? 1 : 0, springCfg);
    rightActiveAnim.value = withSpring(isRightActive ? 1 : 0, springCfg);

    if (reducedMotion) {
      leftBounce.value = 1;
      rightBounce.value = 1;
      pulseOpacity.value = 0;
      return;
    }

    if (isLeftActive) {
      leftBounce.value = withSequence(
        withTiming(1.11, { duration: 105, easing: Easing.out(Easing.cubic) }),
        withSpring(1, { damping: 11, stiffness: 260, mass: 0.6 })
      );
      pulseX.value = PULSE_END_X;
      pulseOpacity.value = withSequence(
        withTiming(0.88, { duration: 55 }),
        withTiming(0.88, { duration: 185 }),
        withTiming(0, { duration: 130 })
      );
      pulseX.value = withTiming(PULSE_START_X, {
        duration: 310,
        easing: Easing.inOut(Easing.cubic),
      });
    } else {
      rightBounce.value = withSequence(
        withTiming(1.11, { duration: 105, easing: Easing.out(Easing.cubic) }),
        withSpring(1, { damping: 11, stiffness: 260, mass: 0.6 })
      );
      pulseX.value = PULSE_START_X;
      pulseOpacity.value = withSequence(
        withTiming(0.88, { duration: 55 }),
        withTiming(0.88, { duration: 185 }),
        withTiming(0, { duration: 130 })
      );
      pulseX.value = withTiming(PULSE_END_X, {
        duration: 310,
        easing: Easing.inOut(Easing.cubic),
      });
    }
  }, [
    isLeftActive,
    isRightActive,
    leftActiveAnim,
    leftBounce,
    pulseOpacity,
    pulseX,
    reducedMotion,
    rightActiveAnim,
    rightBounce,
  ]);

  useEffect(() => {
    if (reducedMotion) {
      blinkLeft.value = 1;
      blinkRight.value = 1;
      return;
    }

    blinkLeft.value = withRepeat(
      withSequence(
        withDelay(2800, withTiming(0.14, { duration: 75 })),
        withTiming(1, { duration: 110 }),
        withDelay(2100, withTiming(1, { duration: 100 }))
      ),
      -1,
      false
    );

    blinkRight.value = withRepeat(
      withSequence(
        withDelay(4200, withTiming(0.14, { duration: 75 })),
        withTiming(1, { duration: 110 }),
        withDelay(1900, withTiming(1, { duration: 100 }))
      ),
      -1,
      false
    );
  }, [blinkLeft, blinkRight, reducedMotion]);

  const leftBotStyle = useAnimatedStyle(() => {
    const t = swipeProgress
      ? isArabic
        ? swipeProgress.value
        : 1 - swipeProgress.value
      : leftActiveAnim.value;
    const clamped = Math.max(0, Math.min(1, t));
    return {
      transform: [
        { translateY: -clamped * 0.8 },
        { scale: (0.9 + clamped * 0.14) * leftBounce.value },
      ],
    };
  });

  const rightBotStyle = useAnimatedStyle(() => {
    const t = swipeProgress
      ? isArabic
        ? 1 - swipeProgress.value
        : swipeProgress.value
      : rightActiveAnim.value;
    const clamped = Math.max(0, Math.min(1, t));
    return {
      transform: [
        { translateY: -clamped * 0.8 },
        { scale: (0.9 + clamped * 0.14) * rightBounce.value },
      ],
    };
  });

  const leftEyesStyle = useAnimatedStyle(() => {
    const t = swipeProgress
      ? isArabic
        ? swipeProgress.value
        : 1 - swipeProgress.value
      : leftActiveAnim.value;
    const clamped = Math.max(0, Math.min(1, t));
    return {
      transform: [
        { translateX: (1 - clamped) * 2.4 },
        { rotate: `${(-10 + (1 - clamped) * 4).toFixed(2)}deg` },
        { scaleY: (0.62 + clamped * 0.38) * blinkLeft.value },
      ],
    };
  });

  const rightEyesStyle = useAnimatedStyle(() => {
    const t = swipeProgress
      ? isArabic
        ? 1 - swipeProgress.value
        : swipeProgress.value
      : rightActiveAnim.value;
    const clamped = Math.max(0, Math.min(1, t));
    return {
      transform: [
        { translateX: -(1 - clamped) * 2.4 },
        { rotate: `${(8 - (1 - clamped) * 4).toFixed(2)}deg` },
        { scaleY: (0.62 + clamped * 0.38) * blinkRight.value },
      ],
    };
  });

  const bridgePulseStyle = useAnimatedStyle(() => {
    if (swipeProgress) {
      const p = Math.max(0, Math.min(1, swipeProgress.value));
      const x = isArabic
        ? PULSE_END_X - p * (PULSE_END_X - PULSE_START_X)
        : PULSE_START_X + p * (PULSE_END_X - PULSE_START_X);
      const midAmt = Math.sin(p * Math.PI);
      return {
        opacity: midAmt * 0.8,
        transform: [
          { translateX: x - 2.75 },
          { scale: 0.7 + midAmt * 0.45 },
        ],
      };
    }
    return {
      opacity: pulseOpacity.value,
      transform: [{ translateX: pulseX.value - 2.75 }],
    };
  });

  const shadowStyle = useAnimatedStyle(() => ({
    shadowColor: colors.shadowColor,
    shadowOpacity: colors.shadowOpacity,
  }));

  const overlayScrollStyle = useAnimatedStyle(() => {
    if (!scrollOffsetY) {
      return { transform: [{ translateY: 0 }] };
    }
    const weight = swipeProgress
      ? Math.max(0, Math.min(1, swipeProgress.value))
      : mode === 'normal'
        ? 1
        : 0;
    return {
      transform: [{ translateY: -scrollOffsetY.value * weight }],
    };
  });

  const handleSelect = (next: HomeMode) => {
    if (next === mode) {
      Haptics.selectionAsync().catch(() => {});
      if (!reducedMotion) {
        if (next === leftMode) {
          leftBounce.set(
            withSequence(
              withTiming(0.92, { duration: 65 }),
              withSpring(1, { damping: 11, stiffness: 280 })
            )
          );
        } else {
          rightBounce.set(
            withSequence(
              withTiming(0.92, { duration: 65 }),
              withSpring(1, { damping: 11, stiffness: 280 })
            )
          );
        }
      }
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onChangeMode(next);
  };

  const labelFor = (tab: HomeMode) =>
    tab === 'spongy'
      ? isArabic
        ? 'سبونجي'
        : 'Spongy'
      : isArabic
        ? 'العادي'
        : 'Normal';

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.overlay,
        { top: topOffset, height: FUZZY_SWITCHER_HEIGHT },
        overlayScrollStyle,
        style,
      ]}
    >
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.stage,
          { width: FUZZY_SWITCHER_WIDTH, height: FUZZY_SWITCHER_HEIGHT },
          styles.shadowBase,
          shadowStyle,
        ]}
      >
        {/* Small pinched plush bridge connecting the two fuzzy bots */}
        <View style={styles.bridgeLayer} pointerEvents="none">
          <Svg
            width={FUZZY_SWITCHER_WIDTH}
            height={FUZZY_STAGE_HEIGHT}
            viewBox={`0 0 ${FUZZY_SWITCHER_WIDTH} ${FUZZY_STAGE_HEIGHT}`}
          >
            <Defs>
              <LinearGradient id="fuzzBridgeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <Stop
                  offset="0%"
                  stopColor={isLeftActive ? colors.bridgeA : colors.bridgeB}
                />
                <Stop offset="50%" stopColor={colors.bridgeB} />
                <Stop
                  offset="100%"
                  stopColor={isRightActive ? colors.bridgeA : colors.bridgeB}
                />
              </LinearGradient>
            </Defs>
            <Path
              d={BRIDGE_PATH}
              fill="url(#fuzzBridgeGrad)"
              stroke={colors.bridgeEdge}
              strokeWidth={0.85}
            />
            <Path
              d="M 68 18.4 C 77 20.6 95 20.6 104 18.4"
              fill="none"
              stroke={colors.activeHi}
              strokeOpacity={0.55}
              strokeWidth={0.9}
              strokeLinecap="round"
            />
            <Line
              x1={BRIDGE_MID_X - 3}
              y1={19.4}
              x2={BRIDGE_MID_X - 3}
              y2={17.7}
              stroke={colors.furInactive}
              strokeWidth={1.1}
              strokeLinecap="round"
              opacity={0.75}
            />
            <Line
              x1={BRIDGE_MID_X + 2.5}
              y1={25.1}
              x2={BRIDGE_MID_X + 2.5}
              y2={26.8}
              stroke={colors.furInactive}
              strokeWidth={1.1}
              strokeLinecap="round"
              opacity={0.75}
            />
          </Svg>
          <Animated.View
            style={[
              styles.bridgePulseDot,
              { backgroundColor: colors.pulseDot },
              bridgePulseStyle,
            ]}
          />
        </View>

        {/* Left fuzzy cloud bot */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.botWrap,
            { left: LEFT_CX - BOT_LOCAL_CX },
            leftBotStyle,
          ]}
        >
          <FuzzyBotBody side="left" active={isLeftActive} colors={colors} />
          <Animated.View style={[styles.eyesRow, leftEyesStyle]}>
            <View style={[styles.eyePill, { backgroundColor: colors.eye }]}>
              <View style={[styles.eyeGloss, { backgroundColor: colors.eyeGloss }]} />
            </View>
            <View style={[styles.eyePill, { backgroundColor: colors.eye }]}>
              <View style={[styles.eyeGloss, { backgroundColor: colors.eyeGloss }]} />
            </View>
          </Animated.View>
        </Animated.View>

        {/* Right fuzzy cloud bot */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.botWrap,
            { left: RIGHT_CX - BOT_LOCAL_CX },
            rightBotStyle,
          ]}
        >
          <FuzzyBotBody side="right" active={isRightActive} colors={colors} />
          <Animated.View style={[styles.eyesRow, rightEyesStyle]}>
            <View style={[styles.eyePill, { backgroundColor: colors.eye }]}>
              <View style={[styles.eyeGloss, { backgroundColor: colors.eyeGloss }]} />
            </View>
            <View style={[styles.eyePill, { backgroundColor: colors.eye }]}>
              <View style={[styles.eyeGloss, { backgroundColor: colors.eyeGloss }]} />
            </View>
          </Animated.View>
        </Animated.View>

        {/* Crisp micro-labels centered directly beneath each fuzzy bot */}
        <View pointerEvents="none" style={styles.labelsRow}>
          <View style={styles.labelCell}>
            <Text
              numberOfLines={1}
              style={[
                styles.labelText,
                {
                  color: isLeftActive ? colors.labelActive : colors.labelInactive,
                  fontFamily: isLeftActive ? fontBold : fontMedium,
                },
              ]}
            >
              {labelFor(leftMode)}
            </Text>
          </View>
          <View style={styles.labelCell}>
            <Text
              numberOfLines={1}
              style={[
                styles.labelText,
                {
                  color: isRightActive ? colors.labelActive : colors.labelInactive,
                  fontFamily: isRightActive ? fontBold : fontMedium,
                },
              ]}
            >
              {labelFor(rightMode)}
            </Text>
          </View>
        </View>

        {/* Generous touch targets covering each bot + half the bridge */}
        <View style={styles.hitRow} pointerEvents="box-none">
          <Pressable
            onPress={() => handleSelect(leftMode)}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 0 }}
            accessibilityRole="tab"
            accessibilityState={{ selected: isLeftActive }}
            accessibilityLabel={labelFor(leftMode)}
            style={styles.hitHalf}
          />
          <Pressable
            onPress={() => handleSelect(rightMode)}
            hitSlop={{ top: 8, bottom: 8, left: 0, right: 6 }}
            accessibilityRole="tab"
            accessibilityState={{ selected: isRightActive }}
            accessibilityLabel={labelFor(rightMode)}
            style={styles.hitHalf}
          />
        </View>
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 60,
  },
  stage: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  shadowBase: {
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 7,
    elevation: 5,
  },
  bridgeLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: FUZZY_SWITCHER_WIDTH,
    height: FUZZY_STAGE_HEIGHT,
  },
  bridgePulseDot: {
    position: 'absolute',
    top: 19.5,
    left: 0,
    width: 5.5,
    height: 5.5,
    borderRadius: 2.75,
  },
  botWrap: {
    position: 'absolute',
    top: 0,
    width: BOT_BOX_W,
    height: BOT_BOX_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyesRow: {
    position: 'absolute',
    top: 17,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.8,
  },
  eyePill: {
    width: 4.5,
    height: 8.6,
    borderRadius: 2.25,
    overflow: 'hidden',
  },
  eyeGloss: {
    position: 'absolute',
    top: 1.4,
    left: 1,
    width: 1.5,
    height: 1.5,
    borderRadius: 0.75,
  },
  labelsRow: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: FUZZY_LABEL_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  labelCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelText: {
    fontSize: 9.5,
    lineHeight: 11,
    letterSpacing: 0.15,
  },
  hitRow: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
  },
  hitHalf: {
    flex: 1,
  },
});
