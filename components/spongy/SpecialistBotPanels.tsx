import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import useTheme from '@/hooks/useTheme';
import { AIGoalGeneratorModal } from '@/components/AIGoalGeneratorModal';
import { KeyboardModalSheet } from '@/components/keyboard';
import { formatDurationCompact, getSpongyPalette } from './spongyTheme';
import { LiquidModePill, LiquidSwipePanel } from './LiquidDrag';

export type BotTab = 'spongy' | 'goals' | 'spaces' | 'streak';

interface SpecialistBotPanelsProps {
  activeBot: BotTab;
  onSelectBot: (bot: BotTab) => void;
  userId: string;
  dayKey: string;
  isArabic: boolean;
  botInsights: any;
  streakRhythm: any;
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
  hideTabStrip?: boolean;
  onCloseModal?: () => void;
}

const BOTS: Array<{ key: BotTab; en: string; ar: string; icon: string; color: string }> = [
  { key: 'spongy', en: 'Spongy', ar: 'سبونجي', icon: 'sparkles-outline', color: '#dbd4fd' },
  { key: 'goals', en: 'Goals', ar: 'الأهداف', icon: 'trophy-outline', color: '#f6e5c9' },
  { key: 'spaces', en: 'Spaces', ar: 'المساحات', icon: 'layers-outline', color: '#defef9' },
  { key: 'streak', en: 'Streak', ar: 'الاستمرارية', icon: 'flame-outline', color: '#e5f19d' },
];

export const SpecialistBotPanels: React.FC<SpecialistBotPanelsProps> = ({
  activeBot,
  onSelectBot,
  userId,
  isArabic,
  botInsights,
  streakRhythm,
  onConfirmLink,
  onToggleLowEnergy,
  onRescueYesterday,
  onToggleCompanion,
  onGenerateSpaceBlueprint,
  onCommitSpaceBlueprint,
  hideTabStrip = false,
  onCloseModal,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const router = useRouter();
  const [aiGoalVisible, setAiGoalVisible] = useState(false);
  const [spaceModalVisible, setSpaceModalVisible] = useState(false);
  const [spacePrompt, setSpacePrompt] = useState('');
  const [spaceDraft, setSpaceDraft] = useState<any | null>(null);
  const [spaceBusy, setSpaceBusy] = useState(false);

  const currentYear = new Date().getFullYear();

  const handleGenerateSpace = async () => {
    if (!spacePrompt.trim()) return;
    setSpaceBusy(true);
    try {
      const bp = await onGenerateSpaceBlueprint(spacePrompt.trim());
      setSpaceDraft(bp);
    } finally {
      setSpaceBusy(false);
    }
  };

  const handleSaveSpace = async () => {
    if (!spaceDraft) return;
    setSpaceBusy(true);
    try {
      await onCommitSpaceBlueprint({
        userId,
        categoryName: spaceDraft.categoryName,
        categoryIcon: spaceDraft.categoryIcon,
        categoryColor: spaceDraft.categoryColor,
        subCategoryName: spaceDraft.subCategoryName,
        projectName: spaceDraft.projectName,
        projectDescription: spaceDraft.projectDescription,
      });
      setSpaceDraft(null);
      setSpacePrompt('');
      setSpaceModalVisible(false);
    } finally {
      setSpaceBusy(false);
    }
  };

  const rhythmColor = (state: string) => {
    switch (state) {
      case 'completed':
        return palette.lime;
      case 'rescued':
        return palette.mint;
      case 'rest_shield':
        return palette.lavender;
      case 'low_energy':
        return palette.cream;
      case 'unplanned_pause':
        return palette.roseTint;
      default:
        return palette.surfaceHigh;
    }
  };

  const panelContent = (
    <>
      {/* Goals Bot Panel */}
      {activeBot === 'goals' && (
        <View
          style={[
            hideTabStrip ? styles.standalonePanel : styles.panel,
            !hideTabStrip && { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={[styles.panelHeader, isArabic && styles.rowRtl]}>
            {!hideTabStrip ? (
              <Text style={[styles.panelTitle, { color: palette.ink }]}>
                {isArabic ? 'بوت الأهداف' : 'Goals Bot'}
              </Text>
            ) : (
              <View />
            )}
            <TouchableOpacity
              onPress={() => {
                onCloseModal?.();
                router.push(`/goals-detail?year=${currentYear}&title=${currentYear}` as any);
              }}
              style={[styles.jumpBtn, { borderColor: palette.border }]}
            >
              <Text style={[styles.jumpText, { color: palette.rose }]}>
                {isArabic ? 'فتح الأهداف' : 'Open Goals'}
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            activeOpacity={0.86}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setAiGoalVisible(true);
            }}
            style={[styles.primaryBtn, { backgroundColor: palette.rose }]}
          >
            <Ionicons name="sparkles" size={16} color={palette.onRose} />
            <Text style={[styles.primaryBtnText, { color: palette.onRose }]}>
              {isArabic ? 'إنشاء هدف شهري/سنوي بالذكاء الاصطناعي' : 'AI Monthly / Yearly Goal Creator'}
            </Text>
          </TouchableOpacity>

          {(botInsights?.goalSuggestions || []).length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.subLabel, { color: palette.inkMuted }]}>
                {isArabic ? 'اقتراحات ربط (تأكيد قبل الربط)' : 'Confirm-before-link suggestions'}
              </Text>
              {botInsights.goalSuggestions.map((s: any) => (
                <TouchableOpacity
                  key={`${s.logId}_${s.goalId}`}
                  style={[styles.sugRow, { backgroundColor: palette.surfaceHigh, borderColor: palette.border }, isArabic && styles.rowRtl]}
                  onPress={() =>
                    onConfirmLink({
                      userId,
                      activityLogIds: [s.logId],
                      entityKind: 'goal',
                      existingEntityId: s.goalId,
                    })
                  }
                >
                  <Ionicons name="link-outline" size={14} color={palette.rose} />
                  <Text style={[styles.sugText, { color: palette.ink }]} numberOfLines={1}>
                    {isArabic
                      ? `ربط "${s.logTitle}" بـ "${s.goalText}"؟`
                      : `Link "${s.logTitle}" → "${s.goalText}"?`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <View style={styles.section}>
            <Text style={[styles.subLabel, { color: palette.inkMuted }]}>
              {isArabic ? 'الأهداف النشطة' : 'Tracked Goals'}
            </Text>
            {(botInsights?.activeGoals || []).slice(0, 4).map((g: any) => (
              <View
                key={g._id}
                style={[styles.statRow, { borderBottomColor: palette.border }, isArabic && styles.rowRtl]}
              >
                <Text style={[styles.statTitle, { color: palette.ink }]} numberOfLines={1}>
                  {g.text}
                </Text>
                <Text style={[styles.statVal, { color: palette.rose }]}>
                  {g.logCount > 0 ? formatDurationCompact(g.durationMs, isArabic) : '—'}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Spaces Bot Panel */}
      {activeBot === 'spaces' && (
        <View
          style={[
            hideTabStrip ? styles.standalonePanel : styles.panel,
            !hideTabStrip && { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={[styles.panelHeader, isArabic && styles.rowRtl]}>
            {!hideTabStrip ? (
              <Text style={[styles.panelTitle, { color: palette.ink }]}>
                {isArabic ? 'بوت المساحات والمشاريع' : 'Spaces Bot'}
              </Text>
            ) : (
              <View />
            )}
            <TouchableOpacity
              onPress={() => {
                onCloseModal?.();
                router.push('/(tabs)/spaces' as any);
              }}
              style={[styles.jumpBtn, { borderColor: palette.border }]}
            >
              <Text style={[styles.jumpText, { color: palette.lavender }]}>
                {isArabic ? 'فتح المساحات' : 'Open Spaces'}
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            activeOpacity={0.86}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setSpaceModalVisible(true);
            }}
            style={[styles.primaryBtn, { backgroundColor: palette.lavender }]}
          >
            <Ionicons name="sparkles" size={16} color={palette.onLavender} />
            <Text style={[styles.primaryBtnText, { color: palette.onLavender }]}>
              {isArabic ? 'إنشاء مساحة / مشروع بالذكاء الاصطناعي' : 'AI Space & Project Creator'}
            </Text>
          </TouchableOpacity>

          {(botInsights?.spaceClusters || []).length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.subLabel, { color: palette.inkMuted }]}>
                {isArabic ? 'مجموعات متكررة بدون ربط' : 'Recurring unlinked clusters'}
              </Text>
              {botInsights.spaceClusters.map((c: any) => (
                <TouchableOpacity
                  key={c.keyword}
                  style={[styles.sugRow, { backgroundColor: palette.surfaceHigh, borderColor: palette.border }, isArabic && styles.rowRtl]}
                  onPress={() =>
                    onConfirmLink({
                      userId,
                      activityLogIds: c.logIds,
                      entityKind: 'project',
                      existingEntityId: c.existingProjectId || undefined,
                      createEntityName: c.existingProjectId ? undefined : c.label,
                    })
                  }
                >
                  <Ionicons name="folder-open-outline" size={14} color={palette.lavender} />
                  <Text style={[styles.sugText, { color: palette.ink }]} numberOfLines={1}>
                    {c.existingProjectId
                      ? isArabic
                        ? `ربط ${c.count} جلسات بـ "${c.label}"`
                        : `Link ${c.count} sessions → "${c.label}"`
                      : isArabic
                      ? `إنشاء مشروع "${c.label}" وربط ${c.count} جلسات`
                      : `Create "${c.label}" & link ${c.count} sessions`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <View style={styles.section}>
            <Text style={[styles.subLabel, { color: palette.inkMuted }]}>
              {isArabic ? 'المشاريع النشطة' : 'Active Projects'}
            </Text>
            {(botInsights?.activeProjects || []).slice(0, 4).map((p: any) => (
              <View
                key={p._id}
                style={[styles.statRow, { borderBottomColor: palette.border }, isArabic && styles.rowRtl]}
              >
                <Text style={[styles.statTitle, { color: palette.ink }]} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={[styles.statVal, { color: palette.lavender }]}>
                  {p.logCount > 0 ? formatDurationCompact(p.durationMs, isArabic) : '—'}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Streak Bot Panel */}
      {activeBot === 'streak' && (
        <View
          style={[
            hideTabStrip ? styles.standalonePanel : styles.panel,
            !hideTabStrip && { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={[styles.panelHeader, isArabic && styles.rowRtl]}>
            <View style={[styles.streakTitleRow, isArabic && styles.rowRtl]}>
              <Ionicons name="flame" size={20} color={palette.lime} />
              <Text style={[styles.panelTitle, { color: palette.ink }]}>
                {isArabic
                  ? `سلسلة ${streakRhythm?.activeStreak ?? 0} أيام`
                  : `${streakRhythm?.activeStreak ?? 0}-Day Streak`}
              </Text>
            </View>
            <Text style={[styles.allowanceText, { color: palette.inkMuted }]}>
              {isArabic
                ? `إجازات غير مخططة: ${streakRhythm?.unplannedPausesThisMonth ?? 0}/${streakRhythm?.monthlyAllowance ?? 3}`
                : `Unplanned pauses: ${streakRhythm?.unplannedPausesThisMonth ?? 0}/${streakRhythm?.monthlyAllowance ?? 3}`}
            </Text>
          </View>

          {/* 7-Day Honest Rhythm Strip */}
          <View style={[styles.rhythmRow, isArabic && styles.rowRtl]}>
            {(streakRhythm?.rhythm || []).map((day: any) => (
              <View key={day.dayKey} style={styles.rhythmCell}>
                <View
                  style={[
                    styles.rhythmDot,
                    { backgroundColor: rhythmColor(day.state), borderColor: palette.border },
                  ]}
                />
                <Text style={[styles.rhythmDay, { color: palette.inkMuted }]}>
                  {day.dayKey.slice(-2)}
                </Text>
              </View>
            ))}
          </View>

          {streakRhythm?.avoidanceFlagged && (
            <View
              style={[
                styles.warningBox,
                {
                  backgroundColor: palette.roseTint,
                  borderColor: palette.rose,
                },
              ]}
            >
              <Text style={[styles.warningText, { color: palette.rose }]}>
                {isArabic
                  ? 'ملاحظة صادقة: تكرر التوقف غير المخطط. جرب وضع الطاقة المنخفضة 15 دقيقة لحماية الزخم.'
                  : 'Honest pattern note: repeated unplanned pauses paused free streak shields. Try a 15m Low-Energy pivot instead.'}
              </Text>
            </View>
          )}

          <View style={[styles.toggleRow, { borderColor: palette.border }, isArabic && styles.rowRtl]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.toggleTitle, { color: palette.ink }]}>
                {isArabic ? 'وضع 15 دقيقة طاقة منخفضة' : '15m Low-Energy Mode'}
              </Text>
              <Text style={[styles.toggleSub, { color: palette.inkMuted }]}>
                {isArabic ? 'أقل جهد يومي يحافظ على الزخم الحقيقي' : 'Minimum viable day to keep momentum honest'}
              </Text>
            </View>
            <Switch
              value={streakRhythm?.currentMode === 'low_energy'}
              onValueChange={(val) => onToggleLowEnergy(val)}
            />
          </View>

          <View style={[styles.toggleRow, { borderColor: palette.border }, isArabic && styles.rowRtl]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.toggleTitle, { color: palette.ink }]}>
                {isArabic ? 'رفيق شاشة القفل والإشعارات' : 'Lock-Screen Companion'}
              </Text>
              <Text style={[styles.toggleSub, { color: palette.inkMuted }]}>
                {isArabic ? 'إشعار مستمر بتحكم سريع طوال اليوم' : 'Persistent state-adaptive notification controls'}
              </Text>
            </View>
            <Switch
              value={streakRhythm?.companionEnabled ?? true}
              onValueChange={(val) => onToggleCompanion(val)}
            />
          </View>

          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync();
              onRescueYesterday();
            }}
            style={[styles.secondaryBtn, { backgroundColor: palette.surfaceHigh, borderColor: palette.border }]}
          >
            <Ionicons name="medkit-outline" size={16} color={palette.mint} />
            <Text style={[styles.secondaryBtnText, { color: palette.ink }]}>
              {isArabic ? 'إنقاذ الأمس وعلاج الستريك' : 'Rescue Yesterday & Heal Streak'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );

  return (
    <View style={styles.container}>
      {/* Bot Switcher Strip */}
      {!hideTabStrip && (
        <LiquidModePill<BotTab>
          options={BOTS.map((b) => ({
            key: b.key,
            label: isArabic ? b.ar : b.en,
            icon: b.icon,
            activeColor:
              b.key === 'goals'
                ? palette.cream
                : b.key === 'spaces'
                ? palette.mint
                : b.key === 'streak'
                ? palette.lime
                : palette.lavender,
            activeTextColor:
              b.key === 'goals'
                ? palette.onCream
                : b.key === 'spaces'
                ? palette.onMint
                : b.key === 'streak'
                ? palette.onLime
                : palette.onLavender,
          }))}
          value={activeBot}
          onChange={onSelectBot}
          rtl={isArabic}
          height={34}
          fontSize={10.5}
          variant="ripple"
          shellBg={palette.surface}
          shellBorder={palette.border}
          thumbBg={palette.lavender}
          activeTextColor={palette.onLavender}
          idleTextColor={palette.inkMuted}
          lockPageId="specialist-bot-pill"
        />
      )}

      {hideTabStrip ? (
        panelContent
      ) : (
        <LiquidSwipePanel
          activeKey={activeBot}
          order={['spongy', 'goals', 'spaces', 'streak']}
          variant="droplet"
          rtl={isArabic}
          onSwipeIndex={(next) => onSelectBot(next as BotTab)}
          lockPageId="specialist-bot-swipe"
        >
          {panelContent}
        </LiquidSwipePanel>
      )}

      {/* Existing AI Goal Generator Modal — now hosted exclusively inside Goals Bot */}
      <AIGoalGeneratorModal
        visible={aiGoalVisible}
        onClose={() => setAiGoalVisible(false)}
        year={currentYear}
        month={new Date().getMonth()}
        userId={userId}
        isArabic={isArabic}
      />

      {/* AI Space & Project Creator Modal */}
      <KeyboardModalSheet
        variant="dialog"
        visible={spaceModalVisible}
        onClose={() => setSpaceModalVisible(false)}
        backdropColor="rgba(14,15,20,0.72)"
      >
        <View style={[styles.modalCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 16 }}>
            <View style={[styles.panelHeader, isArabic && styles.rowRtl]}>
              <Text style={[styles.panelTitle, { color: palette.ink }]}>
                {isArabic ? 'إنشاء مساحة ذكية' : 'AI Space Creator'}
              </Text>
              <TouchableOpacity onPress={() => setSpaceModalVisible(false)}>
                <Ionicons name="close" size={22} color={palette.inkMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              value={spacePrompt}
              onChangeText={setSpacePrompt}
              placeholder={
                isArabic
                  ? 'مثال: مساحة لعملاء التصميم مع مشروع إعادة تصميم موقع'
                  : 'e.g. Client design space with a landing page redesign project'
              }
              placeholderTextColor={palette.inkMuted}
              multiline
              style={[
                styles.spaceInput,
                {
                  backgroundColor: palette.surfaceHigh,
                  borderColor: palette.border,
                  color: palette.ink,
                  textAlign: isArabic ? 'right' : 'left',
                },
              ]}
            />

            {spaceDraft && (
              <View style={[styles.draftBox, { backgroundColor: palette.surfaceHigh, borderColor: palette.border }]}>
                <Text style={[styles.draftText, { color: palette.ink }]}>
                  {`${isArabic ? 'المساحة:' : 'Space:'} ${spaceDraft.categoryName}`}
                </Text>
                {spaceDraft.subCategoryName ? (
                  <Text style={[styles.draftSub, { color: palette.inkMuted }]}>
                    {`${isArabic ? 'فرعي:' : 'Sub:'} ${spaceDraft.subCategoryName}`}
                  </Text>
                ) : null}
                <Text style={[styles.draftSub, { color: palette.inkMuted }]}>
                  {`${isArabic ? 'مشروع:' : 'Project:'} ${spaceDraft.projectName}`}
                </Text>
              </View>
            )}

            <TouchableOpacity
              disabled={spaceBusy}
              onPress={spaceDraft ? handleSaveSpace : handleGenerateSpace}
              style={[styles.primaryBtn, { backgroundColor: palette.mint }]}
            >
              {spaceBusy ? (
                <ActivityIndicator size="small" color={palette.onMint} />
              ) : (
                <Text style={[styles.primaryBtnText, { color: palette.onMint }]}>
                  {spaceDraft
                    ? isArabic
                      ? 'تأكيد وإنشاء'
                      : 'Confirm & Create'
                    : isArabic
                    ? 'اقتراح الهيكل'
                    : 'Generate Blueprint'}
                </Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardModalSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  standalonePanel: {
    gap: 12,
  },
  strip: {
    flexDirection: 'row',
    gap: 8,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  botTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1,
  },
  botLabel: {
    fontSize: 11,
    fontWeight: '800',
  },
  panel: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 16,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  streakTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  panelTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  allowanceText: {
    fontSize: 11,
    fontWeight: '700',
  },
  jumpBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  jumpText: {
    fontSize: 11,
    fontWeight: '800',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  section: {
    gap: 8,
  },
  subLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  sugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  sugText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  statTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  statVal: {
    fontSize: 12,
    fontWeight: '800',
  },
  rhythmRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  rhythmCell: {
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  rhythmDot: {
    width: '100%',
    height: 24,
    borderRadius: 8,
    borderWidth: 1,
  },
  rhythmDay: {
    fontSize: 10,
    fontWeight: '700',
  },
  warningBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  warningText: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toggleTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  toggleSub: {
    fontSize: 11,
    marginTop: 2,
  },
  modalCard: {
    width: '100%',
    maxHeight: '100%',
    flexShrink: 1,
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
  },
  spaceInput: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    minHeight: 80,
    fontSize: 14,
  },
  draftBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  draftText: {
    fontSize: 14,
    fontWeight: '800',
  },
  draftSub: {
    fontSize: 12,
    fontWeight: '600',
  },
});
