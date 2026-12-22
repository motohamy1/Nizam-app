import React from 'react';
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';
import { SpecialistBotPanels } from './SpecialistBotPanels';
import { LiquidSheenPressable } from './LiquidDrag';

export type CrewBotKey = 'goals' | 'spaces' | 'streak';

interface FreeCrewDockProps {
  hasMorningGap: boolean;
  userId: string;
  dayKey: string;
  isArabic: boolean;
  botInsights: any;
  streakRhythm: any;
  activeBotModal: CrewBotKey | null;
  onSelectBot: (bot: CrewBotKey | null) => void;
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

const BOT_GOALS_IMG = require('@/assets/images/spongy/bot-goals.png');
const BOT_SPACES_IMG = require('@/assets/images/spongy/bot-spaces.png');
const BOT_STREAK_IMG = require('@/assets/images/spongy/bot-streak.png');

export const FreeCrewDock: React.FC<FreeCrewDockProps> = ({
  hasMorningGap,
  userId,
  dayKey,
  isArabic,
  botInsights,
  streakRhythm,
  activeBotModal,
  onSelectBot,
  onConfirmLink,
  onToggleLowEnergy,
  onRescueYesterday,
  onToggleCompanion,
  onGenerateSpaceBlueprint,
  onCommitSpaceBlueprint,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);

  const goalSuggestionsCount = botInsights?.goalSuggestions?.length ?? 0;
  const activeGoalsCount = botInsights?.activeGoals?.length ?? 0;
  const goalsBadge =
    goalSuggestionsCount > 0
      ? `?${goalSuggestionsCount}`
      : `${activeGoalsCount}`;

  const spacePatternsCount = botInsights?.spaceClusters?.length ?? 0;
  const spacesBadge = spacePatternsCount > 0 ? `?${spacePatternsCount}` : '✓';

  const streakDays = streakRhythm?.activeStreak ?? 0;
  const streakBadge = isArabic ? `${streakDays}ي` : `${streakDays}d`;

  const bots: Array<{
    key: CrewBotKey;
    label: string;
    img: any;
    badge: string;
    badgeBg: string;
    badgeFg: string;
  }> = [
    {
      key: 'goals',
      label: isArabic ? 'الأهداف' : 'Goals',
      img: BOT_GOALS_IMG,
      badge: goalsBadge,
      badgeBg: palette.rose,
      badgeFg: palette.onRose,
    },
    {
      key: 'spaces',
      label: isArabic ? 'المساحات' : 'Spaces',
      img: BOT_SPACES_IMG,
      badge: spacesBadge,
      badgeBg: palette.lavender,
      badgeFg: palette.onLavender,
    },
    {
      key: 'streak',
      label: isArabic ? 'الاستمرار' : 'Streak',
      img: BOT_STREAK_IMG,
      badge: streakBadge,
      badgeBg: palette.lime,
      badgeFg: palette.onLime,
    },
  ];

  const modalTitle =
    activeBotModal === 'goals'
      ? isArabic
        ? 'بوت الأهداف'
        : 'Goals Bot'
      : activeBotModal === 'spaces'
      ? isArabic
        ? 'بوت المساحات'
        : 'Spaces Bot'
      : isArabic
      ? 'بوت الاستمرارية'
      : 'Streak Bot';

  return (
    <View style={styles.wrapper}>
      {/* Meta Row */}
      <View style={[styles.metaRow, isArabic && styles.rowRtl]}>
        <Text style={[styles.metaLeft, { color: palette.inkMuted }]} numberOfLines={1}>
          {isArabic
            ? 'فريق المساعدين · اضغط على أي بوت'
            : 'SPECIALIST CREW · TAP A BOT'}
        </Text>
        <Text style={[styles.metaRight, { color: palette.lavender }]}>
          {isArabic ? 'الفريق' : 'FREE CREW'}
        </Text>
      </View>

      {/* Free-Floating 3D Plush Crew */}
      <View style={[styles.crewRow, isArabic && styles.rowRtl]}>
        {bots.map((bot) => (
          <LiquidSheenPressable
            key={bot.key}
            variant="droplet"
            sheenColor={isDarkMode ? 'rgba(255,255,255,0.28)' : 'rgba(108,56,233,0.16)'}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onSelectBot(bot.key);
            }}
            accessibilityLabel={bot.label}
            style={styles.botBtn}
          >
            <View style={styles.avatarWrap}>
              <Image source={bot.img} style={styles.avatar} resizeMode="contain" />
              <View
                style={[
                  styles.badge,
                  isArabic ? { left: -2 } : { right: -2 },
                  { backgroundColor: bot.badgeBg },
                ]}
              >
                <Text style={[styles.badgeText, { color: bot.badgeFg }]}>
                  {bot.badge}
                </Text>
              </View>
            </View>
            <Text style={[styles.botLabel, { color: palette.inkMuted }]}>
              {bot.label}
            </Text>
          </LiquidSheenPressable>
        ))}
      </View>

      {/* Specialist Bot Modal Sheet */}
      <Modal
        visible={activeBotModal !== null}
        transparent
        animationType="slide"
        onRequestClose={() => onSelectBot(null)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => onSelectBot(null)}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: palette.border }]} />
            <View style={[styles.sheetHeader, isArabic && styles.rowRtl]}>
              <Text style={[styles.sheetTitle, { color: palette.ink }]}>
                {modalTitle}
              </Text>
              <TouchableOpacity
                onPress={() => onSelectBot(null)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={[
                  styles.closeBtn,
                  { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
                ]}
              >
                <Ionicons name="close" size={16} color={palette.ink} />
              </TouchableOpacity>
            </View>

            {activeBotModal && (
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.sheetScroll}
              >
                <SpecialistBotPanels
                  activeBot={activeBotModal}
                  hideTabStrip
                  onCloseModal={() => onSelectBot(null)}
                  onSelectBot={(next) => {
                    if (next === 'spongy') {
                      onSelectBot(null);
                    } else {
                      onSelectBot(next);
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
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    gap: 6,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  metaLeft: {
    fontFamily: MONO_FONT,
    fontSize: 8,
    fontWeight: '600',
    letterSpacing: 0.45,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  metaRight: {
    fontFamily: MONO_FONT,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.45,
    textTransform: 'uppercase',
  },
  crewRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-end',
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  botBtn: {
    alignItems: 'center',
    gap: 3,
  },
  avatarWrap: {
    position: 'relative',
    width: 62,
    height: 62,
  },
  avatar: {
    width: 62,
    height: 62,
  },
  badge: {
    position: 'absolute',
    top: -1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    shadowColor: '#0E0F14',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.24,
    shadowRadius: 6,
    elevation: 4,
  },
  badgeText: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '700',
    lineHeight: 10,
  },
  botLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    lineHeight: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(14, 15, 20, 0.58)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '78%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 12,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 999,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    paddingBottom: 16,
  },
});
