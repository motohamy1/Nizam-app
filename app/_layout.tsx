import { ThemeProvider } from "@/hooks/useTheme";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { enableFreeze } from "react-native-screens";
import "fast-text-encoding";
import "react-native-get-random-values";
import "../utils/backgroundTask";
import {
  useFonts,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  Cairo_500Medium,
  Cairo_600SemiBold,
  Cairo_700Bold,
  Cairo_800ExtraBold,
  Cairo_900Black,
} from '@expo-google-fonts/cairo';
import { ArchivoBlack_400Regular } from '@expo-google-fonts/archivo-black';
import { OleoScript_700Bold } from '@expo-google-fonts/oleo-script';

enableFreeze(true);
// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync().catch(() => {});

const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL || "https://dummy-fallback.convex.cloud";
const convex = new ConvexReactClient(convexUrl, {
  unsavedChangesWarning: false,
});

import WelcomeOnboarding from "@/components/WelcomeOnboarding";
import ScreenBackground from "@/components/ScreenBackground";
import AppAlertHost from "@/components/AppAlertHost";
import NotificationToastHost from "@/components/NotificationToastHost";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { useOnboarding } from "@/hooks/useOnboarding";
import { useSyncManager } from "@/hooks/useSyncManager";
import React, { useEffect } from "react";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { useSpongyCompanion } from "@/hooks/useSpongyCompanion";
import { useSpongyPassiveSignals } from "@/hooks/useSpongyPassiveSignals";
import { useNotificationOrchestrator } from "@/hooks/useNotificationOrchestrator";

const AppOrchestrators = React.memo(function AppOrchestrators() {
  useSyncManager();
  const { userId, language, notificationsEnabled, user } = useAuth();
  const isRealUser = Boolean(userId && !(typeof userId === 'string' && userId.startsWith('guest_')));
  useNotificationOrchestrator({ userId, language, notificationsEnabled, user });
  useSpongyCompanion({ userId, language });
  useSpongyPassiveSignals({ userId, enabled: isRealUser });
  return null;
});

function RootLayoutContent() {
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    Cairo_500Medium,
    Cairo_600SemiBold,
    Cairo_700Bold,
    Cairo_800ExtraBold,
    Cairo_900Black,
    ArchivoBlack_400Regular,
    OleoScript_700Bold,
  });

  const { isLoading, setLanguage } = useAuth();
  const { isFirstLaunch, completeOnboarding } = useOnboarding();

  useEffect(() => {
    if (!isLoading && isFirstLaunch !== null && fontsLoaded) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [isLoading, isFirstLaunch, fontsLoaded]);

  if (isLoading || isFirstLaunch === null || !fontsLoaded) return null;

  if (isFirstLaunch) {
    return (
      <WelcomeOnboarding
        onComplete={async (lang) => {
          await setLanguage(lang);
          await completeOnboarding();
        }}
      />
    );
  }

  return (
    <ScreenBackground>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="auth" options={{ presentation: 'modal' }} />
        <Stack.Screen name="goals-detail" options={{ animation: 'slide_from_right', gestureEnabled: true }} />
        <Stack.Screen name="notification-inspector" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      </Stack>
    </ScreenBackground>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <ThemeProvider>
          <KeyboardProvider statusBarTranslucent navigationBarTranslucent>
            <ConvexProvider client={convex}>
              <AuthProvider>
                <AppOrchestrators />
                <RootLayoutContent />
                <NotificationToastHost />
                <AppAlertHost />
              </AuthProvider>
            </ConvexProvider>
          </KeyboardProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
