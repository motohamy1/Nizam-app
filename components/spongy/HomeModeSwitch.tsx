import React from 'react';
import useTheme from '@/hooks/useTheme';
import { getSpongyPalette } from './spongyTheme';
import { LiquidModePill } from './LiquidDrag';

export type HomeMode = 'spongy' | 'normal';

interface HomeModeSwitchProps {
  mode: HomeMode;
  onChangeMode: (next: HomeMode) => void;
  isArabic: boolean;
  variant?: 'default' | 'embedded' | 'notch';
}

const PILL_WIDTH = 176;
const PILL_HEIGHT = 32;

export const HomeModeSwitch: React.FC<HomeModeSwitchProps> = ({
  mode,
  onChangeMode,
  isArabic,
  variant = 'default',
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);

  const isEmbedded = variant === 'embedded';
  const isNotch = variant === 'notch';
  const isDarkSpongyNotch = isNotch && mode === 'spongy' && isDarkMode;

  const shellBg = isNotch
    ? 'transparent'
    : isEmbedded
      ? 'rgba(24, 4, 43, 0.08)'
      : palette.surface;
  const shellBorder = isNotch
    ? 'transparent'
    : isEmbedded
      ? 'rgba(24, 4, 43, 0.16)'
      : palette.border;
  const thumbBg = isNotch
    ? isDarkSpongyNotch
      ? palette.lavender
      : '#C084FC'
    : isEmbedded
      ? '#18042B'
      : palette.lavender;
  const activeText = isNotch
    ? isDarkSpongyNotch
      ? palette.onLavender
      : '#18042B'
    : isEmbedded
      ? '#FFFFFF'
      : palette.onLavender;
  const idleText = isNotch
    ? 'rgba(255, 255, 255, 0.76)'
    : isEmbedded
      ? 'rgba(24, 4, 43, 0.72)'
      : palette.inkMuted;

  return (
    <LiquidModePill<HomeMode>
      options={[
        { key: 'spongy', label: isArabic ? 'سبونجي' : 'Spongy' },
        { key: 'normal', label: isArabic ? 'العادي' : 'Normal' },
      ]}
      value={mode}
      onChange={onChangeMode}
      rtl={isArabic}
      width={PILL_WIDTH}
      height={PILL_HEIGHT}
      shellBg={shellBg}
      shellBorder={shellBorder}
      thumbBg={thumbBg}
      activeTextColor={activeText}
      idleTextColor={idleText}
      variant="pill"
      fontSize={12}
      lockPageId={
        isNotch
          ? 'home-mode-switch-notch'
          : isEmbedded
            ? 'home-mode-switch-embedded'
            : 'home-mode-switch-float'
      }
    />
  );
};
