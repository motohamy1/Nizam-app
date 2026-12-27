import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useTheme from '@/hooks/useTheme';
import { getAppFont } from '@/utils/globalFont';
import {
  type WisdomCadence,
  type WisdomEntry,
  type WisdomOrder,
  type WisdomPreferences,
} from '@/utils/dailyWisdom';

interface WisdomSettingsSheetProps {
  visible: boolean;
  onClose: () => void;
  isArabic: boolean;
  prefs: WisdomPreferences;
  activeEntry: WisdomEntry;
  isPinned: boolean;
  onUpdatePrefs: (updater: (prev: WisdomPreferences) => WisdomPreferences) => void;
}

const CADENCE_OPTIONS: ReadonlyArray<{
  key: WisdomCadence;
  en: string;
  ar: string;
}> = [
  { key: '8h', en: '8h', ar: '8 ساعات' },
  { key: '12h', en: '12h', ar: '12 ساعة' },
  { key: '24h', en: 'Daily', ar: 'يومياً' },
  { key: '72h', en: '3 Days', ar: '3 أيام' },
  { key: 'manual', en: 'Manual', ar: 'يدوي' },
];

const ORDER_OPTIONS: ReadonlyArray<{
  key: WisdomOrder;
  en: string;
  ar: string;
  icon: 'list-outline' | 'shuffle-outline';
}> = [
  { key: 'sequential', en: 'In Order', ar: 'بالترتيب', icon: 'list-outline' },
  { key: 'shuffled', en: 'Shuffled', ar: 'عشوائي', icon: 'shuffle-outline' },
];

export const WisdomSettingsSheet: React.FC<WisdomSettingsSheetProps> = ({
  visible,
  onClose,
  isArabic,
  prefs,
  activeEntry,
  isPinned,
  onUpdatePrefs,
}) => {
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();

  const fontMedium = getAppFont('medium', isArabic);
  const fontSemiBold = getAppFont('semiBold', isArabic);
  const fontBold = getAppFont('bold', isArabic);
  const fontExtraBold = getAppFont('extraBold', isArabic);

  const anchorValue = isArabic ? prefs.customAnchorAr : prefs.customAnchorEn;
  const anchorPlaceholder = isArabic
    ? 'أضف سطراً قصيراً بجانب التاريخ…'
    : 'Add a short note next to the date…';
  const textAlign = isArabic ? 'right' : 'left';
  const rowDir = isArabic ? styles.rowRtl : undefined;

  const handleStep = (delta: number) => {
    Haptics.selectionAsync().catch(() => {});
    onUpdatePrefs((prev) => ({
      ...prev,
      pinnedQuoteId: null,
      manualOffset: prev.manualOffset + delta,
    }));
  };

  const handleTogglePin = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onUpdatePrefs((prev) => ({
      ...prev,
      pinnedQuoteId: isPinned ? null : activeEntry.id,
    }));
  };

  const handleSelectCadence = (cadence: WisdomCadence) => {
    Haptics.selectionAsync().catch(() => {});
    onUpdatePrefs((prev) => ({
      ...prev,
      cadence,
      pinnedQuoteId: cadence === 'manual' ? prev.pinnedQuoteId : null,
    }));
  };

  const handleSelectOrder = (order: WisdomOrder) => {
    Haptics.selectionAsync().catch(() => {});
    onUpdatePrefs((prev) => ({
      ...prev,
      order,
      pinnedQuoteId: null,
    }));
  };

  const handleReshuffle = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onUpdatePrefs((prev) => ({
      ...prev,
      pinnedQuoteId: null,
      shuffleSeed: prev.shuffleSeed + 1,
    }));
  };

  const handleAnchorChange = (text: string) => {
    const cleaned = text.slice(0, 42);
    onUpdatePrefs((prev) =>
      isArabic
        ? { ...prev, customAnchorAr: cleaned }
        : { ...prev, customAnchorEn: cleaned }
    );
  };

  const handleResetAnchor = () => {
    Haptics.selectionAsync().catch(() => {});
    handleAnchorChange('');
  };

  const backdropColor = isDarkMode ? 'rgba(0, 0, 0, 0.62)' : 'rgba(24, 4, 43, 0.36)';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.overlay, { backgroundColor: backdropColor }]}>
          <TouchableWithoutFeedback onPress={onClose}>
            <View style={styles.backdrop} />
          </TouchableWithoutFeedback>

          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 14, 22),
              },
            ]}
          >
            <View style={[styles.grabHandle, { backgroundColor: colors.border }]} />

            <View style={[styles.headerRow, rowDir]}>
              <View style={[styles.titleWrap, rowDir]}>
                <View style={[styles.headerBadge, { backgroundColor: colors.specialBg }]}>
                  <Ionicons name="sparkles" size={16} color={colors.primary} />
                </View>
                <Text
                  style={[
                    styles.title,
                    { color: colors.text, fontFamily: fontExtraBold, textAlign },
                  ]}
                  numberOfLines={1}
                >
                  {isArabic ? 'حكمة اليوم' : 'Daily Wisdom'}
                </Text>
              </View>

              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={isArabic ? 'إغلاق' : 'Close'}
                style={[
                  styles.closeBtn,
                  { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                ]}
              >
                <Ionicons name="close" size={18} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.body}
            >
              <View
                style={[
                  styles.previewCard,
                  { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                ]}
              >
                <Text
                  style={[
                    styles.previewText,
                    { color: colors.text, fontFamily: fontBold, textAlign },
                  ]}
                >
                  {isArabic ? activeEntry.ar : activeEntry.en}
                </Text>

                <View style={[styles.previewActions, rowDir]}>
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => handleStep(-1)}
                    style={[
                      styles.actionPill,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Ionicons
                      name={isArabic ? 'chevron-forward' : 'chevron-back'}
                      size={15}
                      color={colors.text}
                    />
                    <Text
                      style={[
                        styles.actionText,
                        { color: colors.text, fontFamily: fontSemiBold },
                      ]}
                    >
                      {isArabic ? 'السابقة' : 'Prev'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={handleTogglePin}
                    style={[
                      styles.actionPill,
                      isPinned
                        ? { backgroundColor: colors.primary, borderColor: colors.primary }
                        : { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Ionicons
                      name={isPinned ? 'pin' : 'pin-outline'}
                      size={14}
                      color={isPinned ? colors.primaryText : colors.text}
                    />
                    <Text
                      style={[
                        styles.actionText,
                        {
                          color: isPinned ? colors.primaryText : colors.text,
                          fontFamily: fontSemiBold,
                        },
                      ]}
                    >
                      {isPinned
                        ? isArabic
                          ? 'مثبّتة'
                          : 'Pinned'
                        : isArabic
                        ? 'تثبيت'
                        : 'Pin'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={() => handleStep(1)}
                    style={[
                      styles.actionPill,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Text
                      style={[
                        styles.actionText,
                        { color: colors.text, fontFamily: fontSemiBold },
                      ]}
                    >
                      {isArabic ? 'التالية' : 'Next'}
                    </Text>
                    <Ionicons
                      name={isArabic ? 'chevron-back' : 'chevron-forward'}
                      size={15}
                      color={colors.text}
                    />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.section}>
                <Text
                  style={[
                    styles.sectionLabel,
                    { color: colors.textMuted, fontFamily: fontBold, textAlign },
                  ]}
                >
                  {isArabic ? 'سرعة التغيير' : 'Change Speed'}
                </Text>
                <View style={[styles.wrapRow, rowDir]}>
                  {CADENCE_OPTIONS.map((opt) => {
                    const selected = prefs.cadence === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        activeOpacity={0.78}
                        onPress={() => handleSelectCadence(opt.key)}
                        style={[
                          styles.optionPill,
                          selected
                            ? { backgroundColor: colors.primary, borderColor: colors.primary }
                            : {
                                backgroundColor: colors.surfaceHigh,
                                borderColor: colors.border,
                              },
                        ]}
                      >
                        <Text
                          style={[
                            styles.optionText,
                            {
                              color: selected ? colors.primaryText : colors.text,
                              fontFamily: selected ? fontBold : fontMedium,
                            },
                          ]}
                        >
                          {isArabic ? opt.ar : opt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.section}>
                <View style={[styles.sectionHeaderRow, rowDir]}>
                  <Text
                    style={[
                      styles.sectionLabel,
                      { color: colors.textMuted, fontFamily: fontBold, textAlign },
                    ]}
                  >
                    {isArabic ? 'طريقة العرض' : 'Order'}
                  </Text>
                  {prefs.order === 'shuffled' && (
                    <Pressable
                      onPress={handleReshuffle}
                      hitSlop={8}
                      style={[styles.inlineLink, rowDir]}
                    >
                      <Ionicons name="refresh" size={13} color={colors.primary} />
                      <Text
                        style={[
                          styles.inlineLinkText,
                          { color: colors.primary, fontFamily: fontBold },
                        ]}
                      >
                        {isArabic ? 'خلط جديد' : 'Reshuffle'}
                      </Text>
                    </Pressable>
                  )}
                </View>

                <View
                  style={[
                    styles.segmentedTrack,
                    rowDir,
                    { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                  ]}
                >
                  {ORDER_OPTIONS.map((opt) => {
                    const selected = prefs.order === opt.key;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        activeOpacity={0.82}
                        onPress={() => handleSelectOrder(opt.key)}
                        style={[
                          styles.segmentBtn,
                          rowDir,
                          selected && { backgroundColor: colors.primary },
                        ]}
                      >
                        <Ionicons
                          name={opt.icon}
                          size={14}
                          color={selected ? colors.primaryText : colors.textMuted}
                        />
                        <Text
                          style={[
                            styles.segmentText,
                            {
                              color: selected ? colors.primaryText : colors.text,
                              fontFamily: selected ? fontBold : fontMedium,
                            },
                          ]}
                        >
                          {isArabic ? opt.ar : opt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.section}>
                <View style={[styles.sectionHeaderRow, rowDir]}>
                  <Text
                    style={[
                      styles.sectionLabel,
                      { color: colors.textMuted, fontFamily: fontBold, textAlign },
                    ]}
                  >
                    {isArabic ? 'سطر شخصي اختياري' : 'Personal Line (Optional)'}
                  </Text>
                  {anchorValue.length > 0 && (
                    <Pressable onPress={handleResetAnchor} hitSlop={8}>
                      <Text
                        style={[
                          styles.inlineLinkText,
                          { color: colors.primary, fontFamily: fontBold },
                        ]}
                      >
                        {isArabic ? 'مسح' : 'Clear'}
                      </Text>
                    </Pressable>
                  )}
                </View>

                <TextInput
                  value={anchorValue}
                  onChangeText={handleAnchorChange}
                  maxLength={42}
                  placeholder={anchorPlaceholder}
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="done"
                  style={[
                    styles.anchorInput,
                    {
                      backgroundColor: colors.surfaceHigh,
                      borderColor: colors.border,
                      color: colors.text,
                      fontFamily: fontSemiBold,
                      textAlign,
                    },
                  ]}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: '84%',
  },
  grabHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    includeFontPadding: false,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    gap: 18,
    paddingBottom: 6,
  },
  previewCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  previewText: {
    fontSize: 15.5,
    lineHeight: 24,
    includeFontPadding: false,
  },
  previewActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionPill: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  actionText: {
    fontSize: 12.5,
    includeFontPadding: false,
  },
  section: {
    gap: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    fontSize: 12.5,
    includeFontPadding: false,
  },
  inlineLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  inlineLinkText: {
    fontSize: 12,
    includeFontPadding: false,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionPill: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: {
    fontSize: 12.5,
    includeFontPadding: false,
  },
  segmentedTrack: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    height: 36,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  segmentText: {
    fontSize: 12.5,
    includeFontPadding: false,
  },
  anchorInput: {
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 13.5,
    includeFontPadding: false,
  },
});

export default WisdomSettingsSheet;
