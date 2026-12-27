import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import useTheme from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import {
  subscribeNotificationToast,
  type NotificationToastItem,
  type ToastTone,
} from '@/utils/notificationToast';

const TONE_ICON: Record<ToastTone, keyof typeof Ionicons.glyphMap> = {
  info: 'notifications-outline',
  success: 'checkmark-circle',
  warning: 'time-outline',
  timer: 'timer-outline',
};

export default function NotificationToastHost() {
  const { colors, isDarkMode } = useTheme();
  const { language } = useAuth();
  const isArabic = language === 'ar';
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [toast, setToast] = useState<NotificationToastItem | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeNotificationToast((item) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setToast(item);
      if (item) {
        timerRef.current = setTimeout(() => {
          setToast(null);
          timerRef.current = null;
        }, item.durationMs ?? 3600);
      }
    });
    return () => {
      unsubscribe();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!toast) return null;

  const accent =
    toast.tone === 'success'
      ? colors.success
      : toast.tone === 'warning'
      ? colors.warning
      : toast.tone === 'timer'
      ? colors.primary
      : colors.info;

  const handlePress = () => {
    const route = toast.route;
    setToast(null);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (route) {
      try {
        router.push(route as any);
      } catch {}
    }
  };

  return (
    <Animated.View
      entering={FadeInUp.duration(220)}
      exiting={FadeOutUp.duration(180)}
      pointerEvents="box-none"
      style={[styles.wrapper, { top: Math.max(insets.top + 8, 16) }]}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={handlePress}
        style={[
          styles.card,
          {
            backgroundColor: isDarkMode ? '#1C1E26' : '#FFFFFF',
            borderColor: accent + '55',
            flexDirection: isArabic ? 'row-reverse' : 'row',
          },
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: accent + '1F' }]}>
          <Ionicons name={TONE_ICON[toast.tone]} size={18} color={accent} />
        </View>
        <View style={[styles.textWrap, isArabic && { alignItems: 'flex-end' }]}>
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              { color: isDarkMode ? '#F5F6FA' : '#11131A' },
              isArabic && { textAlign: 'right' },
            ]}
          >
            {toast.title}
          </Text>
          {toast.body ? (
            <Text
              numberOfLines={2}
              style={[
                styles.body,
                { color: isDarkMode ? '#A7ACBC' : '#5B6172' },
                isArabic && { textAlign: 'right' },
              ]}
            >
              {toast.body}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => setToast(null)}
        >
          <Ionicons name="close" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 9999,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 460,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 10,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  body: {
    fontSize: 12,
    lineHeight: 16,
  },
});
