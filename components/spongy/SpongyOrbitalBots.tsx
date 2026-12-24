import React, { useCallback, useEffect, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type { CrewBotKey } from './FreeCrewDock';
import { SpecialistBotPanels } from './SpecialistBotPanels';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';
import { polarPoint, type WheelGeometry } from './spongyWheelGeometry';

const BOT_GOALS_IMG = require('@/assets/images/spongy/bot-goals.png');
const BOT_SPACES_IMG = require('@/assets/images/spongy/bot-spaces.png');
const BOT_STREAK_IMG = require('@/assets/images/spongy/bot-streak.png');

interface SpongyOrbitalBotsProps {
  geometry: WheelGeometry;
  userId: string;
  dayKey: string;
  isArabic: boolean;
  botInsights: any;
  streakRhythm: any;
  activeBotFilter: CrewBotKey | null;
  focusedBots: CrewBotKey[];
  expandedBot: CrewBotKey | null;
  onTapBot: (bot: CrewBotKey) => void;
  onLongPressBot: (bot: CrewBotKey) => void;
  onCloseWidget: () => void;
  onConfirmLink: (args: {
    userId: string;
    activityLogIds: string[];
    entityKind: 'project' | 'category' | 'subcategory' | 'goal';
    existingEntityId?: string;
    createEntityName?: string;
  }) => void;
  onToggleLowEnergy: (enabled: boolean) => void;
  onRescueYesterday: () => void;
  onToggleCompanion: (enabled: boolean) => void;
  onGenerateSpaceBlueprint: (prompt: string) => Promise<any>;
  onCommitSpaceBlueprint: (bp: any) => Promise<any>;
}

const DEFAULT_BOT_SIZE = 64;

interface OrbitalBotItemProps {
  label: string;
  img: any;
  badge: string;
  color: string;
  badgeFg: string;
  botSize: number;
  left: number;
  top: number;
  isArabic: boolean;
  isFiltered: boolean;
  isResonating: boolean;
  mutedColor: string;
  onPress: () => void;
  onLongPress: () => void;
}

const OrbitalBotItem: React.FC<OrbitalBotItemProps> = React.memo(
  ({
    label,
    img,
    badge,
    color,
    badgeFg,
    botSize,
    left,
    top,
    isArabic,
    isFiltered,
    isResonating,
    mutedColor,
    onPress,
    onLongPress,
  }) => {
    const pressScale = useSharedValue(1);

    const animatedStyle = useAnimatedStyle(() => ({
      transform: [{ scale: pressScale.value }],
    }));

    return (
      <View
        style={[
          styles.botAnchor,
          {
            width: botSize + 10,
            left,
            top,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={isArabic ? 'اضغط لفتح البوت' : 'Tap to open bot'}
          delayLongPress={280}
          onPressIn={() => {
            pressScale.set(withSpring(0.88, { damping: 18, stiffness: 320 }));
          }}
          onPressOut={() => {
            pressScale.set(withSpring(1, { damping: 14, stiffness: 260 }));
          }}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            onPress();
          }}
          onLongPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            onLongPress();
          }}
          style={styles.botPress}
        >
          <Animated.View style={[styles.avatarWrap, animatedStyle]}>
            <Image
              source={img}
              style={{ width: botSize, height: botSize }}
              resizeMode="contain"
            />
            <View
              style={[
                styles.badge,
                isArabic ? { left: -2 } : { right: -2 },
                { backgroundColor: color },
              ]}
            >
              <Text style={[styles.badgeText, { color: badgeFg }]}>{badge}</Text>
            </View>
          </Animated.View>

          <Text
            style={[
              styles.label,
              {
                color: isFiltered ? color : mutedColor,
                fontWeight: isFiltered ? '800' : '700',
              },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </Pressable>
      </View>
    );
  }
);

OrbitalBotItem.displayName = 'OrbitalBotItem';

export const SpongyOrbitalBots: React.FC<SpongyOrbitalBotsProps> = ({
  geometry,
  userId,
  dayKey,
  isArabic,
  botInsights,
  streakRhythm,
  activeBotFilter,
  focusedBots,
  expandedBot,
  onTapBot,
  onLongPressBot,
  onCloseWidget,
  onConfirmLink,
  onToggleLowEnergy,
  onRescueYesterday,
  onToggleCompanion,
  onGenerateSpaceBlueprint,
  onCommitSpaceBlueprint,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);

  // Keep the active bot mounted until the exit animation completes so title,
  // accent color, and panel content never flicker or snap away on close.
  const [renderedBot, setRenderedBot] = useState<CrewBotKey | null>(expandedBot);
  const backdropOpacity = useSharedValue(0);
  const cardProgress = useSharedValue(0);

  const finishClose = useCallback(() => {
    setRenderedBot(null);
  }, []);

  useEffect(() => {
    if (expandedBot) {
      setRenderedBot(expandedBot);
      cancelAnimation(backdropOpacity);
      cancelAnimation(cardProgress);
      backdropOpacity.value = 0;
      cardProgress.value = 0;
      backdropOpacity.value = withTiming(1, {
        duration: 200,
        easing: Easing.out(Easing.cubic),
      });
      cardProgress.value = withSpring(1, {
        damping: 24,
        stiffness: 290,
        mass: 0.78,
      });
    } else if (renderedBot !== null) {
      cancelAnimation(backdropOpacity);
      cancelAnimation(cardProgress);
      backdropOpacity.value = withTiming(0, {
        duration: 160,
        easing: Easing.in(Easing.cubic),
      });
      cardProgress.value = withTiming(
        0,
        {
          duration: 160,
          easing: Easing.in(Easing.cubic),
        },
        (finished) => {
          if (finished) {
            runOnJS(finishClose)();
          }
        }
      );
    }
  }, [expandedBot, renderedBot, backdropOpacity, cardProgress, finishClose]);

  const animatedBackdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  const animatedWidgetStyle = useAnimatedStyle(() => {
    const p = cardProgress.value;
    return {
      opacity: Math.max(0, Math.min(1, p * 1.15)),
      transform: [
        { translateY: (1 - p) * 28 },
        { scale: 0.94 + p * 0.06 },
      ],
    };
  });

  const goalSuggestionsCount = botInsights?.goalSuggestions?.length ?? 0;
  const activeGoalsCount = botInsights?.activeGoals?.length ?? 0;
  const goalsBadge =
    goalSuggestionsCount > 0 ? `?${goalSuggestionsCount}` : `${activeGoalsCount}`;

  const spacePatternsCount = botInsights?.spaceClusters?.length ?? 0;
  const spacesBadge = spacePatternsCount > 0 ? `?${spacePatternsCount}` : '✓';

  const streakDays = streakRhythm?.activeStreak ?? 0;
  const streakBadge = isArabic ? `${streakDays}ي` : `${streakDays}d`;

  const bots: {
    key: CrewBotKey;
    label: string;
    img: any;
    badge: string;
    color: string;
    badgeFg: string;
    angleDeg: number;
  }[] = [
    {
      key: 'streak',
      label: isArabic ? 'الاستمرار' : 'Streak',
      img: BOT_STREAK_IMG,
      badge: streakBadge,
      color: palette.lime,
      badgeFg: palette.onLime,
      angleDeg: geometry.botAnglesDeg[0],
    },
    {
      key: 'spaces',
      label: isArabic ? 'المساحات' : 'Spaces',
      img: BOT_SPACES_IMG,
      badge: spacesBadge,
      color: palette.lavender,
      badgeFg: palette.onLavender,
      angleDeg: geometry.botAnglesDeg[1],
    },
    {
      key: 'goals',
      label: isArabic ? 'الأهداف' : 'Goals',
      img: BOT_GOALS_IMG,
      badge: goalsBadge,
      color: palette.rose,
      badgeFg: palette.onRose,
      angleDeg: geometry.botAnglesDeg[2],
    },
  ];

  const displayBot = renderedBot ?? expandedBot;

  const widgetTitle =
    displayBot === 'goals'
      ? isArabic
        ? 'بوت الأهداف'
        : 'Goals Bot'
      : displayBot === 'spaces'
      ? isArabic
        ? 'بوت المساحات'
        : 'Spaces Bot'
      : isArabic
      ? 'بوت الاستمرارية'
      : 'Streak Bot';

  const widgetAccent =
    displayBot === 'goals'
      ? palette.rose
      : displayBot === 'spaces'
      ? palette.lavender
      : palette.lime;

  const widgetImg =
    displayBot === 'goals'
      ? BOT_GOALS_IMG
      : displayBot === 'spaces'
      ? BOT_SPACES_IMG
      : BOT_STREAK_IMG;

  return (
    <>
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.layer]}>
        {bots.map((bot) => {
          const pt = polarPoint(
            geometry.botOriginX,
            geometry.botOriginY,
            geometry.rBots,
            bot.angleDeg,
            geometry.isArabic
          );
          const isFiltered = activeBotFilter === bot.key;
          const isResonating = focusedBots.includes(bot.key);
          const isElevated = isFiltered || isResonating;

          const botSize = geometry.botSize || DEFAULT_BOT_SIZE;
          return (
            <OrbitalBotItem
              key={bot.key}
              label={bot.label}
              img={bot.img}
              badge={bot.badge}
              color={bot.color}
              badgeFg={bot.badgeFg}
              botSize={botSize}
              left={pt.x - (botSize + 10) / 2}
              top={pt.y - (botSize + 10) / 2}
              isArabic={geometry.isArabic}
              isFiltered={isFiltered}
              isResonating={isResonating}
              mutedColor={isElevated ? palette.ink : palette.inkMuted}
              onPress={() => onTapBot(bot.key)}
              onLongPress={() => onLongPressBot(bot.key)}
            />
          );
        })}
      </View>

      {/* Dedicated Smooth Popup Modal per Bot (Single Reanimated Choreography) */}
      <Modal
        visible={displayBot !== null}
        transparent
        statusBarTranslucent
        animationType="none"
        onRequestClose={onCloseWidget}
      >
        <View style={styles.modalBackdrop}>
          <Animated.View
            style={[styles.backdropFill, animatedBackdropStyle]}
          >
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={onCloseWidget}
            />
          </Animated.View>
          <Animated.View
            style={[
              styles.widgetCard,
              {
                backgroundColor: palette.surface,
                borderColor: widgetAccent,
                marginBottom: Math.max(geometry.dockHeight - 8, 60),
              },
              animatedWidgetStyle,
            ]}
          >
            <View style={[styles.widgetHeader, isArabic && styles.rowRtl]}>
              <View style={[styles.widgetTitleWrap, isArabic && styles.rowRtl]}>
                <Image
                  source={widgetImg}
                  style={styles.widgetAvatar}
                  resizeMode="contain"
                />
                <View style={[styles.widgetDot, { backgroundColor: widgetAccent }]} />
                <Text style={[styles.widgetTitle, { color: palette.ink }]}>
                  {widgetTitle}
                </Text>
              </View>
              <TouchableOpacity
                onPress={onCloseWidget}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={[
                  styles.closeBtn,
                  { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
                ]}
              >
                <Ionicons name="close" size={16} color={palette.ink} />
              </TouchableOpacity>
            </View>

            {displayBot && (
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.widgetScroll}
              >
                <SpecialistBotPanels
                  activeBot={displayBot}
                  hideTabStrip
                  onCloseModal={onCloseWidget}
                  onSelectBot={(next) => {
                    if (next === 'spongy') {
                      onCloseWidget();
                    } else {
                      onLongPressBot(next);
                    }
                  }}
                  userId={userId}
                  dayKey={dayKey}
                  isArabic={isArabic}
                  botInsights={botInsights}
                  streakRhythm={streakRhythm}
                  onConfirmLink={onConfirmLink}
                  onToggleLowEnergy={onToggleLowEnergy}
                  onRescueYesterday={onRescueYesterday}
                  onToggleCompanion={onToggleCompanion}
                  onGenerateSpaceBlueprint={onGenerateSpaceBlueprint}
                  onCommitSpaceBlueprint={onCommitSpaceBlueprint}
                />
              </ScrollView>
            )}
          </Animated.View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  layer: {
    zIndex: 40,
  },
  botAnchor: {
    position: 'absolute',
    alignItems: 'center',
  },
  botPress: {
    alignItems: 'center',
  },
  avatarWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    shadowColor: '#0E0F14',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 4,
    elevation: 4,
  },
  badgeText: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '800',
    lineHeight: 11,
  },
  label: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    marginTop: 2,
    letterSpacing: 0.2,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: 14,
  },
  backdropFill: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(14, 15, 20, 0.56)',
  },
  widgetAvatar: {
    width: 28,
    height: 28,
  },
  widgetCard: {
    maxHeight: '68%',
    borderRadius: 24,
    borderWidth: 1.5,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.38,
    shadowRadius: 24,
    elevation: 18,
  },
  widgetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  widgetTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  widgetDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  widgetTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  widgetScroll: {
    paddingBottom: 8,
  },
});
