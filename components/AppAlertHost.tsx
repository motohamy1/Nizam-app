import useTheme from "@/hooks/useTheme";
import { useAuth } from "@/hooks/useAuth";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  subscribeToAppAlerts,
  type AppAlertButton,
  type AppAlertRequest,
} from "@/utils/appAlert";

type AlertTone = "info" | "success" | "warning" | "danger";

interface ToneConfig {
  tone: AlertTone;
  icon: keyof typeof Ionicons.glyphMap;
}

function resolveTone(request: AppAlertRequest): ToneConfig {
  const hasDestructive = request.buttons.some(
    (button) => button.style === "destructive"
  );
  if (hasDestructive) {
    return { tone: "danger", icon: "trash-outline" };
  }

  const text = `${request.title} ${request.message ?? ""}`.toLowerCase();

  if (
    /success|successfully|updated|copied|saved|بنجاح|تم تحديث|تم نسخ|تم الحفظ/.test(
      text
    )
  ) {
    return { tone: "success", icon: "checkmark-circle-outline" };
  }
  if (
    /error|failed|fail|could not|cannot|can't|invalid|denied|تعذر|فشل|خطأ|غير صحيحة/.test(
      text
    )
  ) {
    return { tone: "danger", icon: "alert-circle-outline" };
  }
  if (
    /warning|notice|required|attention|exceeded|too long|need more|تنبيه|يرجى/.test(
      text
    )
  ) {
    return { tone: "warning", icon: "warning-outline" };
  }
  return { tone: "info", icon: "information-circle-outline" };
}

const AppAlertHost: React.FC = () => {
  const { colors, isDarkMode } = useTheme();
  const { language } = useAuth();
  const isArabic = language === "ar";
  const [queue, setQueue] = useState<AppAlertRequest[]>([]);

  useEffect(
    () =>
      subscribeToAppAlerts((request) =>
        setQueue((prev) => [...prev, request])
      ),
    []
  );

  const current = queue[0] ?? null;

  const closeCurrent = useCallback(() => {
    setQueue((prev) => prev.slice(1));
  }, []);

  const handleDismiss = useCallback(() => {
    if (!current) return;
    if (current.options?.cancelable === false) return;
    const onDismiss = current.options?.onDismiss;
    closeCurrent();
    onDismiss?.();
  }, [current, closeCurrent]);

  const handleButtonPress = useCallback(
    (button: AppAlertButton) => {
      closeCurrent();
      // Run after closing so the dialog disappears immediately, matching the
      // behavior of the native Alert.
      button.onPress?.();
    },
    [closeCurrent]
  );

  if (!current) {
    return null;
  }

  const { tone, icon } = resolveTone(current);
  const toneColor =
    tone === "success"
      ? colors.success
      : tone === "warning"
        ? colors.warning
        : tone === "danger"
          ? colors.danger
          : colors.primary;
  const toneBg =
    tone === "success"
      ? colors.successBg
      : tone === "warning"
        ? colors.warningBg
        : tone === "danger"
          ? colors.dangerBg
          : colors.specialBg;

  const buttonCount = current.buttons.length;
  const totalLabelLength = current.buttons.reduce(
    (sum, button) => sum + (button.text?.length ?? 0),
    0
  );
  const useColumnLayout = buttonCount > 2 || (buttonCount === 2 && totalLabelLength > 26);

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleDismiss}
    >
      <View
        style={[
          styles.overlay,
          {
            backgroundColor: isDarkMode
              ? "rgba(0, 0, 0, 0.62)"
              : "rgba(58, 46, 31, 0.38)",
          },
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleDismiss}
          accessibilityLabel={isArabic ? "إغلاق" : "Close alert"}
        />

        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surfaceHigh,
              borderColor: colors.border,
              shadowColor: colors.shadows.lg.shadowColor,
            },
          ]}
          accessibilityRole="alert"
        >
          <View style={[styles.iconWrap, { backgroundColor: toneBg }]}>
            <Ionicons name={icon} size={26} color={toneColor} />
          </View>

          {current.title ? (
            <Text style={[styles.title, { color: colors.text }]}>
              {current.title}
            </Text>
          ) : null}

          {current.message ? (
            <Text style={[styles.message, { color: colors.textSecondary }]}>
              {current.message}
            </Text>
          ) : null}

          <View
            style={[
              styles.buttonRow,
              {
                flexDirection: useColumnLayout
                  ? "column"
                  : isArabic
                    ? "row-reverse"
                    : "row",
              },
            ]}
          >
            {current.buttons.map((button, index) => {
              const isSingleButton = buttonCount === 1;
              const isCancel = button.style === "cancel";
              const isDestructive = button.style === "destructive";
              const useFilled = !isCancel;
              const backgroundColor = isDestructive
                ? colors.danger
                : useFilled
                  ? colors.primary
                  : colors.surface;
              const textColor = isDestructive
                ? "#1A0C0D"
                : useFilled
                  ? colors.primaryText
                  : colors.text;

              return (
                <TouchableOpacity
                  key={index}
                  activeOpacity={0.82}
                  onPress={() => handleButtonPress(button)}
                  style={[
                    styles.button,
                    useFilled
                      ? { backgroundColor }
                      : [
                          styles.buttonOutline,
                          {
                            backgroundColor,
                            borderColor: colors.border,
                          },
                        ],
                    !useColumnLayout && !isSingleButton && { flex: 1 },
                    isSingleButton && styles.buttonFullWidth,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={button.text ?? "OK"}
                >
                  <Text style={[styles.buttonText, { color: textColor }]}>
                    {button.text ?? "OK"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 20,
    alignItems: "center",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 16,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 19,
    fontWeight: "800",
    letterSpacing: -0.3,
    textAlign: "center",
    marginBottom: 8,
  },
  message: {
    fontSize: 15,
    fontWeight: "500",
    lineHeight: 22,
    textAlign: "center",
  },
  buttonRow: {
    width: "100%",
    marginTop: 22,
    gap: 10,
  },
  button: {
    height: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  buttonOutline: {
    borderWidth: 1,
  },
  buttonFullWidth: {
    width: "100%",
  },
  buttonText: {
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
  },
});

export default AppAlertHost;
