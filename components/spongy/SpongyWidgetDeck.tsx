import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { fillColor, modeColor, textOn } from '@/utils/colorUtils';
import { formatDurationCompact, getSpongyPalette } from './spongyTheme';
import { LiquidDrag, LiquidSheenPressable, type LiquidDragItem } from './LiquidDrag';

interface SpongyWidgetDeckProps {
  widgets: any[];
  autoCompletedTodo: any | null;
  driftMs: number;
  isArabic: boolean;
  onStillWorking: (todoId: string) => void;
  onConfirmAutoDone?: (todoId: string) => void;
  onEasyWinPivot: () => void;
  onTogglePinToNormal: (widget: any) => void;
  onHideWidget: (widgetId: string) => void;
}

interface DeckSlideItem extends LiquidDragItem {
  kind: 'overtime' | 'rebound' | 'widget';
  payload?: any;
}

export const SpongyWidgetDeck: React.FC<SpongyWidgetDeckProps> = ({
  widgets,
  autoCompletedTodo,
  driftMs,
  isArabic,
  onStillWorking,
  onConfirmAutoDone,
  onEasyWinPivot,
  onTogglePinToNormal,
  onHideWidget,
}) => {
  const { colors, isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const showRebound = driftMs >= 15 * 60000;

  const slides = useMemo<DeckSlideItem[]>(() => {
    const list: DeckSlideItem[] = [];
    if (autoCompletedTodo) {
      list.push({ id: `overtime_${autoCompletedTodo._id}`, kind: 'overtime', payload: autoCompletedTodo });
    }
    if (showRebound) {
      list.push({ id: 'rebound_drift', kind: 'rebound' });
    }
    for (const w of widgets) {
      list.push({ id: `widget_${w._id}`, kind: 'widget', payload: w });
    }
    return list;
  }, [autoCompletedTodo, showRebound, widgets]);

  if (slides.length === 0) {
    return null;
  }

  const renderCard = (item: DeckSlideItem) => {
    if (item.kind === 'overtime') {
      const todo = item.payload;
      return (
        <View
          style={[
            styles.card,
            styles.cardFill,
            {
              backgroundColor: colors.surface,
              borderColor: modeColor('#f6e5c9', isDarkMode),
            },
          ]}
        >
          <View style={[styles.row, isArabic && styles.rowRtl]}>
            <Ionicons name="timer-outline" size={18} color={modeColor('#f6e5c9', isDarkMode)} />
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
              {isArabic
                ? `انتهى مؤقت "${todo.text}"`
                : `"${todo.text}" hit 00:00`}
            </Text>
          </View>
          <Text style={[styles.sub, { color: colors.textMuted }]} numberOfLines={2}>
            {isArabic
              ? 'لازلت تعمل عليه؟ أضف الوقت الإضافي بضغطة واحدة.'
              : 'Still going? Bridge your real overtime without losing minutes.'}
          </Text>
          <View style={[styles.ctaRow, isArabic && styles.rowRtl]}>
            {onConfirmAutoDone && (
              <TouchableOpacity
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onConfirmAutoDone(todo._id);
                }}
                style={[styles.cta, styles.ctaInline, { backgroundColor: fillColor('#e5f19d', isDarkMode) }]}
              >
                <Text
                  style={[
                    styles.ctaText,
                    { color: textOn(fillColor('#e5f19d', isDarkMode), '#16270E', '#FFFFFF') },
                  ]}
                >
                  {isArabic ? 'تم' : 'Done'}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onStillWorking(todo._id);
              }}
              style={[
                styles.cta,
                onConfirmAutoDone && styles.ctaInline,
                { backgroundColor: fillColor('#f6e5c9', isDarkMode) },
              ]}
            >
              <Text
                style={[
                  styles.ctaText,
                  { color: textOn(fillColor('#f6e5c9', isDarkMode), '#2D1E0C', '#FFFFFF') },
                ]}
              >
                {isArabic ? '+ لازلت أعمل' : '+ Still Working'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (item.kind === 'rebound') {
      return (
        <View
          style={[
            styles.card,
            styles.cardFill,
            {
              backgroundColor: colors.surface,
              borderColor: isDarkMode ? 'rgba(251,113,133,0.45)' : '#BB2441',
            },
          ]}
        >
          <View style={[styles.row, isArabic && styles.rowRtl]}>
            <Ionicons
              name="refresh-outline"
              size={18}
              color={isDarkMode ? '#FB7185' : '#BB2441'}
            />
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
              {isArabic
                ? `${formatDurationCompact(driftMs, true)} تشتت — لا بأس`
                : `${formatDurationCompact(driftMs, false)} drift logged — zero penalty`}
            </Text>
          </View>
          <Text style={[styles.sub, { color: colors.textMuted }]} numberOfLines={2}>
            {isArabic
              ? 'الستريك سليم. لنعيد الزخم بمهمة خفيفة لمدة 15 دقيقة.'
              : 'Your streak stays intact. Ready for a 15-minute easy win rebound?'}
          </Text>
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync();
              onEasyWinPivot();
            }}
            style={[styles.cta, { backgroundColor: fillColor('#e5f19d', isDarkMode) }]}
          >
            <Text
              style={[
                styles.ctaText,
                { color: textOn(fillColor('#e5f19d', isDarkMode), '#16270E', '#FFFFFF') },
              ]}
            >
              {isArabic ? 'ابدأ فوز 15 دقيقة' : '15m Easy Win'}
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    const w = item.payload;
    return (
      <View
        style={[
          styles.card,
          styles.cardFill,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={[styles.row, isArabic && styles.rowRtl]}>
          <View style={[styles.badge, { backgroundColor: colors.surfaceHigh }]}>
            <Text style={[styles.badgeText, { color: modeColor('#dbd4fd', isDarkMode) }]}>
              {w.scope === 'pinned'
                ? isArabic
                  ? 'مثبت'
                  : 'Pinned'
                : isArabic
                ? 'اليوم'
                : 'Today'}
            </Text>
          </View>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {w.title}
          </Text>
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync();
              onTogglePinToNormal(w);
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={w.pinToNormal ? 'pin' : 'pin-outline'}
              size={16}
              color={w.pinToNormal ? modeColor('#e5f19d', isDarkMode) : colors.textMuted}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync();
              onHideWidget(w._id);
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="close-outline" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  if (slides.length === 1) {
    return (
      <LiquidSheenPressable
        variant="silk"
        sheenColor={isDarkMode ? 'rgba(219,212,253,0.18)' : 'rgba(108,56,233,0.12)'}
      >
        {renderCard(slides[0])}
      </LiquidSheenPressable>
    );
  }

  return (
    <View style={styles.deck}>
      <LiquidDrag<DeckSlideItem>
        items={slides}
        variant="silk"
        rtl={isArabic}
        loop
        height={slides.some((s) => s.kind !== 'widget') ? 132 : 70}
        dotColor={isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(30,27,53,0.18)'}
        dotActiveColor={palette.lavender}
        edgeColorA={palette.lime}
        edgeColorB={palette.lavender}
        lockPageId="spongy-widget-deck"
        renderSlide={(item) => renderCard(item)}
        accessibilityLabel={isArabic ? 'ودجات سبونجي' : 'Spongy widgets'}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  deck: {
    gap: 6,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 8,
    justifyContent: 'center',
  },
  cardFill: {
    flex: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
  },
  sub: {
    fontSize: 12,
    lineHeight: 18,
  },
  cta: {
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    marginTop: 4,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ctaInline: {
    marginTop: 4,
  },
  ctaText: {
    fontSize: 12,
    fontWeight: '800',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
});
