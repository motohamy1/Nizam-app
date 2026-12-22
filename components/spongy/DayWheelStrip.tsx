import React, { useMemo, useRef, useEffect } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import useTheme from '@/hooks/useTheme';
import { fillColor, modeColor, textOn } from '@/utils/colorUtils';
import { formatDayKey } from '@/hooks/useSpongyOrchestrator';

interface DayWheelStripProps {
  selectedDayKey: string;
  todayDayKey: string;
  onSelectDay: (dayKey: string) => void;
  isArabic: boolean;
}

const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_AR = ['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];

export const DayWheelStrip: React.FC<DayWheelStripProps> = ({
  selectedDayKey,
  todayDayKey,
  onSelectDay,
  isArabic,
}) => {
  const { colors, isDarkMode } = useTheme();
  const scrollRef = useRef<any>(null);

  const days = useMemo(() => {
    const [y, m, d] = todayDayKey.split('-').map(Number);
    const base = new Date(y, m - 1, d, 12, 0, 0);
    const list: Array<{ dayKey: string; label: string; dayNum: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const dt = new Date(base.getTime() - i * 86400000);
      list.push({
        dayKey: formatDayKey(dt.getTime()),
        label: isArabic ? DAYS_AR[dt.getDay()] : DAYS_EN[dt.getDay()],
        dayNum: dt.getDate(),
      });
    }
    return list;
  }, [isArabic, todayDayKey]);

  useEffect(() => {
    const t = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: false });
    }, 80);
    return () => clearTimeout(t);
  }, []);

  const isViewingPast = selectedDayKey !== todayDayKey;
  const activeBg = fillColor('#f6e5c9', isDarkMode);
  const activeInk = textOn(activeBg, '#2D1E0C', '#FFFFFF');

  return (
    <View style={styles.wrapper}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.row, isArabic && styles.rowRtl]}
      >
        {days.map((item) => {
          const isSelected = item.dayKey === selectedDayKey;
          const isToday = item.dayKey === todayDayKey;
          return (
            <TouchableOpacity
              key={item.dayKey}
              activeOpacity={0.82}
              onPress={() => {
                Haptics.selectionAsync();
                onSelectDay(item.dayKey);
              }}
              style={[
                styles.chip,
                {
                  backgroundColor: isSelected ? activeBg : colors.surface,
                  borderColor: isSelected
                    ? modeColor('#f6e5c9', isDarkMode)
                    : isToday
                    ? modeColor('#dbd4fd', isDarkMode)
                    : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.dayLabel,
                  { color: isSelected ? activeInk : colors.textMuted },
                ]}
              >
                {item.label}
              </Text>
              <Text
                style={[
                  styles.dayNum,
                  { color: isSelected ? activeInk : colors.text },
                ]}
              >
                {item.dayNum}
              </Text>
              {isToday && (
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: isSelected
                        ? activeInk
                        : modeColor('#dbd4fd', isDarkMode),
                    },
                  ]}
                />
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {isViewingPast && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onSelectDay(todayDayKey);
          }}
          style={[
            styles.todayBtn,
            {
              backgroundColor: fillColor('#dbd4fd', isDarkMode),
              borderColor: colors.border,
            },
          ]}
        >
          <Ionicons
            name="today-outline"
            size={14}
            color={textOn(fillColor('#dbd4fd', isDarkMode), '#23173D', '#FFFFFF')}
          />
          <Text
            style={[
              styles.todayText,
              {
                color: textOn(fillColor('#dbd4fd', isDarkMode), '#23173D', '#FFFFFF'),
              },
            ]}
          >
            {isArabic ? 'العودة لليوم' : 'Back to Today'}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  chip: {
    width: 48,
    height: 60,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dayLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  dayNum: {
    fontSize: 15,
    fontWeight: '800',
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 2,
  },
  todayBtn: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
  },
  todayText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
