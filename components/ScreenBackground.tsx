import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, RadialGradient, Stop, Rect } from 'react-native-svg';
import useTheme from '@/hooks/useTheme';

const GRAIN = require('../assets/images/grain.png');

interface ScreenBackgroundProps {
  children?: React.ReactNode;
  style?: any;
}

const LIGHT_AMBIENT = {
  peachTop: {
    cx: 62, cy: 16, r: 95,
    stops: [
      { offset: 0, color: '#F0D8B8', opacity: 0.8 },
      { offset: 0.34, color: '#F3DDC3', opacity: 0.5 },
      { offset: 0.66, color: '#F5E4CF', opacity: 0.24 },
      { offset: 1, color: '#F5E4CF', opacity: 0 },
    ],
  },
  peachBottom: {
    cx: 10, cy: 86, r: 66,
    stops: [
      { offset: 0, color: '#F3DDC3', opacity: 0.5 },
      { offset: 0.5, color: '#F5E4CF', opacity: 0.26 },
      { offset: 1, color: '#F5E4CF', opacity: 0 },
    ],
  },
  sageTop: {
    cx: 14, cy: 8, r: 64,
    stops: [
      { offset: 0, color: '#E7EFD5', opacity: 0.9 },
      { offset: 0.4, color: '#EAF0DC', opacity: 0.48 },
      { offset: 0.72, color: '#EDF2E2', opacity: 0.22 },
      { offset: 1, color: '#EDF2E2', opacity: 0 },
    ],
  },
  sageBottom: {
    cx: 88, cy: 90, r: 58,
    stops: [
      { offset: 0, color: '#EAF0DC', opacity: 0.5 },
      { offset: 0.55, color: '#EDF2E2', opacity: 0.24 },
      { offset: 1, color: '#EDF2E2', opacity: 0 },
    ],
  },
  cream: {
    cx: 50, cy: 55, r: 80,
    stops: [
      { offset: 0, color: '#F6EBD8', opacity: 0.55 },
      { offset: 0.5, color: '#F7EEDF', opacity: 0.3 },
      { offset: 1, color: '#F7EEDF', opacity: 0 },
    ],
  },
  edge: {
    cx: 50, cy: 46, r: 88,
    stops: [
      { offset: 0, color: '#D8C5A3', opacity: 0 },
      { offset: 0.62, color: '#D8C5A3', opacity: 0 },
      { offset: 0.85, color: '#D8C5A3', opacity: 0.08 },
      { offset: 1, color: '#D8C5A3', opacity: 0.16 },
    ],
  },
} as const;

const LightBackdrop = React.memo(() => (
  <View style={styles.ambientLayer} pointerEvents="none">
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs>
        {(['sageTop', 'peachTop', 'sageBottom', 'peachBottom', 'cream', 'edge'] as const).map((key) => (
          <RadialGradient
            key={key}
            id={`light_${key}`}
            cx={LIGHT_AMBIENT[key].cx}
            cy={LIGHT_AMBIENT[key].cy}
            r={LIGHT_AMBIENT[key].r}
            gradientUnits="userSpaceOnUse"
          >
            {LIGHT_AMBIENT[key].stops.map((s, i) => (
              <Stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
            ))}
          </RadialGradient>
        ))}
      </Defs>
      <Rect x="0" y="0" width="100" height="100" fill="url(#light_sageTop)" />
      <Rect x="0" y="0" width="100" height="100" fill="url(#light_peachTop)" />
      <Rect x="0" y="0" width="100" height="100" fill="url(#light_sageBottom)" />
      <Rect x="0" y="0" width="100" height="100" fill="url(#light_peachBottom)" />
      <Rect x="0" y="0" width="100" height="100" fill="url(#light_cream)" />
      <Rect x="0" y="0" width="100" height="100" fill="url(#light_edge)" />
    </Svg>
  </View>
));
LightBackdrop.displayName = 'LightBackdrop';

const DarkBackdrop = React.memo(() => (
  <>
    <View style={styles.ambientLayer} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="topGlow" cx="50" cy="18" r="118" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#5D7317" stopOpacity="0.23" />
            <Stop offset="0.32" stopColor="#465B12" stopOpacity="0.14" />
            <Stop offset="0.68" stopColor="#27330E" stopOpacity="0.065" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="secondaryGlow" cx="78" cy="54" r="108" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#465B12" stopOpacity="0.075" />
            <Stop offset="0.58" stopColor="#27330E" stopOpacity="0.035" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="vignette" cx="50" cy="42" r="85" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#000000" stopOpacity="0" />
            <Stop offset="0.55" stopColor="#000000" stopOpacity="0" />
            <Stop offset="0.82" stopColor="#000000" stopOpacity="0.28" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0.55" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#topGlow)" />
        <Rect x="0" y="0" width="100" height="100" fill="url(#secondaryGlow)" />
        <Rect x="0" y="0" width="100" height="100" fill="url(#vignette)" />
      </Svg>
    </View>
    {Platform.OS !== 'web' && (
      <Image
        source={GRAIN}
        contentFit="cover"
        cachePolicy="memory-disk"
        style={styles.grainLayer}
        pointerEvents="none"
      />
    )}
  </>
));
DarkBackdrop.displayName = 'DarkBackdrop';

export const ScreenBackground: React.FC<ScreenBackgroundProps> = React.memo(({ children, style }) => {
  const { colors, isDarkMode } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }, style]}>
      {isDarkMode ? <DarkBackdrop /> : <LightBackdrop />}
      {children}
    </View>
  );
});
ScreenBackground.displayName = 'ScreenBackground';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  ambientLayer: {
    ...StyleSheet.absoluteFill,
  },
  grainLayer: {
    ...StyleSheet.absoluteFill,
    opacity: 0.35,
  },
});

export default ScreenBackground;
