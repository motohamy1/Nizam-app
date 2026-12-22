import React, { useCallback, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";

import { useAuth } from "@/hooks/useAuth";
import { useOfflineQuery } from "@/hooks/useOfflineQuery";
import { api } from "@/convex/_generated/api";
import { getAppFont } from "@/utils/globalFont";

interface HomeTopWidgetProps {
  selectedDate?: number;
  todayStart?: number;
  onSelectDate?: (dayStart: number) => void;
  onOpenDayPlanner?: (dayTimestamp: number) => void;
  homeStyles?: any;
  isArabic?: boolean;
  taskCounts?: Map<number, number>;
  onActivePillLayout?: (layout: { x: number; y: number; width: number; height: number; cx: number }) => void;
}

export const BAR_WIDGET_COLOR = "#C084FC";
export const BAR_WIDGET_GRADIENT = ["#C084FC", "#C084FC"] as const; // Backward-compatible alias (no gradient)
export const LIME_ACCENT = BAR_WIDGET_COLOR; // Backward-compatible alias
export const LIME_TOP_GRADIENT = BAR_WIDGET_GRADIENT; // Backward-compatible alias

export const COLOR_DARK_PURPLE = "#18042B"; // Deep obsidian-violet for crisp contrast on #C084FC
export const COLOR_VIOLET_ACCENT = "#5B1497"; // Rich royal violet accent
export const COLOR_WARM_OFFWHITE = COLOR_DARK_PURPLE; // Backward-compatible alias
export const COLOR_VIOLET = COLOR_DARK_PURPLE; // Backward-compatible alias
export const COLOR_BLACK = COLOR_DARK_PURPLE; // Backward-compatible alias
export const COLOR_GOLD_ORANGE = COLOR_VIOLET_ACCENT; // Backward-compatible alias
export const SAND_GOLD_ACCENT = "#f6d7a1";
export const PURPLE_SHIMMER_ACCENT = "#641D7F";
export const PURPLE_SHIMMER_GRADIENT = ["#3B0E4C", "#641D7F", "#8E2CAC", "#521466"] as const;

export const HomeTopWidget: React.FC<HomeTopWidgetProps> = ({
  isArabic = false,
}) => {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { userId } = useAuth();
  const isLocalGuest = typeof userId === "string" && userId.startsWith("guest_");
  const userSettings = useOfflineQuery<any>(
    "auth.getUserSettings",
    api.auth.getUserSettings,
    userId && !isLocalGuest ? { userId } : "skip"
  );

  const widgetRef = useRef<any>(null);

  const handleProfilePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push("/(tabs)/settings");
  }, [router]);

  const fontBold = getAppFont("bold", isArabic);
  const fontBlack = getAppFont("black", isArabic);

  return (
    <View ref={widgetRef} style={styles.shadowWrapper}>
      <View
        style={[
          styles.container,
          {
            paddingTop: insets.top > 0 ? insets.top + 2 : 4,
          },
        ]}
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: BAR_WIDGET_COLOR },
            ]}
          />

          <View
            style={[
              StyleSheet.absoluteFill,
              {
                borderBottomWidth: 1,
                borderBottomColor: "rgba(24, 4, 43, 0.12)",
              },
            ]}
          />
        </View>

        <View style={styles.innerContent}>
          {/* Top Row aligned with the pinned LiquidNotchHeader centered in the middle */}
          <View style={[styles.topRow, isArabic && styles.rowRtl]}>
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={handleProfilePress}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={isArabic ? "الملف الشخصي" : "User Profile"}
              style={styles.profileBtn}
            >
              {userSettings?.profilePictureUrl ? (
                <Image
                  source={{ uri: userSettings.profilePictureUrl }}
                  style={styles.profileAvatar}
                  contentFit="cover"
                />
              ) : (
                <Ionicons name="person" size={16} color={COLOR_DARK_PURPLE} />
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.heroSection}>
            <Text style={[styles.headline, { fontFamily: fontBlack }, isArabic && styles.textRtl]}>
              <Text style={styles.textDark}>
                {isArabic ? "خطّط بوضوح، " : "PLAN WITH CLARITY. "}
              </Text>
              <Text style={styles.textAccent}>
                {isArabic ? "وأنجز بأثر حقيقي." : "OWN YOUR MOMENTUM."}
              </Text>
            </Text>
          </View>

          <View style={[styles.pillarsRow, isArabic && styles.rowRtl]}>
            <View style={styles.pillarTag}>
              <Ionicons name="flash" size={11} color={COLOR_VIOLET_ACCENT} />
              <Text style={[styles.pillarText, { fontFamily: fontBold }]}>
                {isArabic ? "تركيز فائق" : "Deep Focus"}
              </Text>
            </View>
            <View style={styles.pillarTag}>
              <Ionicons name="layers-outline" size={11} color={COLOR_DARK_PURPLE} />
              <Text style={[styles.pillarText, { fontFamily: fontBold }]}>
                {isArabic ? "تنظيم ذكي" : "Smart Planning"}
              </Text>
            </View>
            <View style={styles.pillarTag}>
              <Ionicons name="checkmark-done" size={11} color={COLOR_VIOLET_ACCENT} />
              <Text style={[styles.pillarText, { fontFamily: fontBold }]}>
                {isArabic ? "إنجاز يومي" : "Daily Flow"}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  shadowWrapper: {
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    shadowColor: "#3B0E4C",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 8,
    backgroundColor: "transparent",
  },
  container: {
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    paddingBottom: 15,
    overflow: "hidden",
    position: "relative",
    backgroundColor: BAR_WIDGET_COLOR,
  },
  innerContent: {
    paddingHorizontal: 18,
  },
  topRow: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    marginBottom: 8,
  },
  rowRtl: {
    flexDirection: "row-reverse",
  },
  profileBtn: {
    width: 31,
    height: 31,
    borderRadius: 15.5,
    backgroundColor: "rgba(24, 4, 43, 0.08)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(24, 4, 43, 0.14)",
    overflow: "hidden",
  },
  profileAvatar: {
    width: "100%",
    height: "100%",
  },
  heroSection: {
    marginTop: 4,
    marginBottom: 9,
  },
  headline: {
    fontSize: 23,
    lineHeight: 28,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  textRtl: {
    textAlign: "right",
  },
  textDark: {
    color: COLOR_DARK_PURPLE,
  },
  textAccent: {
    color: "#4A044E",
  },
  pillarsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexWrap: "wrap",
  },
  pillarTag: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(24, 4, 43, 0.08)",
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 12,
    gap: 4.5,
    borderWidth: 1,
    borderColor: "rgba(24, 4, 43, 0.14)",
  },
  pillarText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: COLOR_DARK_PURPLE,
    letterSpacing: 0.1,
  },
});

export default HomeTopWidget;
