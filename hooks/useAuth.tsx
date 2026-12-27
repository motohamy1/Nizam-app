import { Id } from "@/convex/_generated/dataModel";
import * as SecureStore from 'expo-secure-store';
import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";

const memoryStorage: Record<string, string> = {};

const safeStorage = {
  getItem: async (key: string) => {
    try {
      if (Platform.OS === "web") {
        return typeof localStorage !== "undefined" ? localStorage.getItem(key) : memoryStorage[key];
      }
      if (SecureStore && typeof SecureStore.getItemAsync === "function") {
        return await SecureStore.getItemAsync(key);
      }
      return memoryStorage[key] || null;
    } catch (error) {
      return memoryStorage[key] || null;
    }
  },
  setItem: async (key: string, value: string) => {
    try {
      memoryStorage[key] = value;
      if (Platform.OS === "web") {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(key, value);
        }
        return;
      }
      if (SecureStore && typeof SecureStore.setItemAsync === "function") {
        await SecureStore.setItemAsync(key, value);
      }
    } catch (error) {
      console.warn("Storage setItem failed");
    }
  },
  removeItem: async (key: string) => {
    try {
      delete memoryStorage[key];
      if (Platform.OS === "web") {
        if (typeof localStorage !== "undefined") {
          localStorage.removeItem(key);
        }
        return;
      }
      if (SecureStore && typeof SecureStore.deleteItemAsync === "function") {
        await SecureStore.deleteItemAsync(key);
      }
    } catch (error) {
      console.warn("Storage removeItem failed");
    }
  }
};

import { api } from '@/convex/_generated/api';
import { useMutation, useQuery } from 'convex/react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resetNotificationsForAccountSwitch } from '@/utils/notifications';
import {
  adoptLegacyCachesForAccount,
  resetOfflineStateForAccountSwitch,
  retargetQueuedMutationsOwner,
  setActiveAccountId,
} from '@/utils/offlineStorage';
import NetInfo from '@react-native-community/netinfo';
import { resetOfflineMutationGuards } from '@/hooks/useOfflineMutation';
import { retargetSpongyOfflineQueueOwners } from '@/hooks/useSpongyOfflineQueue';

const apiAny = api as any;

interface AuthContextType {
  userId: Id<"users"> | null;
  user: any | null;
  isLoading: boolean;
  isAnonymous: boolean;
  language: string;
  notificationsEnabled: boolean;
  userName: string | null;
  userEmail: string | null;
  signIn: (id: Id<"users">) => Promise<void>;
  signOut: () => Promise<void>;
  linkAccount: (id: Id<"users">) => Promise<void>;
  setLanguage: (lang: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [userId, setUserId] = useState<Id<"users"> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingLanguage, setPendingLanguage] = useState<string | null>(null);
  
  const createAnonMutation = useMutation(api.auth.createAnonymousUser);
  const updateSettingsMutation = useMutation(api.auth.updateSettings);
  const reassignUserDataMutation = useMutation(api.auth.reassignUserData);
  const isLocalGuest = typeof userId === 'string' && userId.startsWith('guest_');
  const user = useQuery(api.auth.getUserSettings, (userId && !isLocalGuest) ? { userId } : "skip");

  const upgradingGuestRef = useRef(false);

  // Keep the offline cache namespace in sync with the active account BEFORE
  // children render, so every cache key produced this pass is account-scoped.
  const resolvedAccountId = userId ? String(userId) : null;
  setActiveAccountId(resolvedAccountId);

  useEffect(() => {
    const initAuth = async () => {
      try {
        const id = await safeStorage.getItem("userId");
        if (id) {
          await adoptLegacyCachesForAccount(id);
          setUserId(id as Id<"users">);
        } else {
          // Never block cold start on a network round-trip; start immediately with
          // a local guest ID and upgrade to a real Convex user in the background.
          const localAnonId = `guest_${Date.now()}_${Math.floor(Math.random() * 10000)}` as Id<"users">;
          setUserId(localAnonId);
          safeStorage.setItem("userId", localAnonId).catch(() => {});
        }
      } catch (error) {
        console.warn("Auth initialization failed", error);
        const fallbackId = (`guest_${Date.now()}`) as Id<"users">;
        setUserId(fallbackId);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);

  // Move the previous account's cloud data + still-queued offline writes onto
  // the new account when an ephemeral (guest/anonymous) session becomes a real
  // account, then drop every cache/overlay/tombstone from the old account.
  const applyAccountSwitch = useCallback(
    async (
      nextId: Id<"users"> | null,
      opts?: { previousId?: string | null; carryOver?: boolean }
    ) => {
      const previousId = opts?.previousId ?? (userId ? String(userId) : null);
      const next = nextId ? String(nextId) : null;

      if (previousId && next && previousId !== next) {
        if (opts?.carryOver) {
          try {
            await reassignUserDataMutation({
              fromUserId: previousId,
              toUserId: nextId as Id<"users">,
            });
          } catch (e) {
            console.warn('Failed to move previous account data to new account', e);
          }
          try {
            await retargetQueuedMutationsOwner(previousId, next);
          } catch {}
          try {
            await retargetSpongyOfflineQueueOwners(previousId, next);
          } catch {}
        }
        await resetNotificationsForAccountSwitch(previousId);
      }

      await resetOfflineStateForAccountSwitch(next);
      resetOfflineMutationGuards();
      setActiveAccountId(next);
      setUserId(nextId);
      if (nextId) {
        await safeStorage.setItem("userId", nextId);
      } else {
        await safeStorage.removeItem("userId");
      }
    },
    [userId, reassignUserDataMutation]
  );

  // Background auto-upgrade: whenever connected and userId is a temporary guest ID, upgrade to real Convex user
  useEffect(() => {
    if (
      !userId ||
      typeof userId !== 'string' ||
      !userId.startsWith('guest_')
    ) {
      return;
    }
    const previousId = String(userId);
    let cancelled = false;

    const upgradeGuest = async () => {
      if (cancelled || upgradingGuestRef.current) return;
      upgradingGuestRef.current = true;
      try {
        const newAnonId = await createAnonMutation();
        if (cancelled) {
          upgradingGuestRef.current = false;
          return;
        }
        // Carry anything created while offline under the local guest id over
        // to the new anonymous account so it does not stay orphaned.
        try {
          await reassignUserDataMutation({
            fromUserId: previousId,
            toUserId: newAnonId as Id<"users">,
          });
        } catch (e) {
          console.warn('Failed to move guest data to anonymous account', e);
        }
        try {
          await retargetQueuedMutationsOwner(previousId, String(newAnonId));
        } catch {}
        try {
          await retargetSpongyOfflineQueueOwners(previousId, String(newAnonId));
        } catch {}

        if (cancelled) {
          upgradingGuestRef.current = false;
          return;
        }
        await resetOfflineStateForAccountSwitch(String(newAnonId));
        resetOfflineMutationGuards();
        setActiveAccountId(String(newAnonId));
        setUserId(newAnonId);
        await safeStorage.setItem("userId", newAnonId);
      } catch {
        // Offline or transient failure: keep the guest session usable and retry
        // as soon as connectivity returns.
        upgradingGuestRef.current = false;
      }
    };

    void upgradeGuest();
    // A cold start while offline must not leave the account stuck on a guest
    // id forever: retry the upgrade on the next connectivity change.
    const unsubscribe = NetInfo.addEventListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) {
        void upgradeGuest();
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [userId, createAnonMutation, reassignUserDataMutation]);

  const signIn = useCallback(async (id: Id<"users">) => {
    const previousId = userId ? String(userId) : null;
    const wasEphemeral =
      !!previousId && (previousId.startsWith('guest_') || user?.isAnonymous === true);
    await applyAccountSwitch(id, { previousId, carryOver: wasEphemeral });
  }, [userId, user?.isAnonymous, applyAccountSwitch]);

  const signOut = useCallback(async () => {
    const oldUserId = userId ? String(userId) : null;
    try {
      const pushToken = await AsyncStorage.getItem('NIZAM_EXPO_PUSH_TOKEN').catch(() => null);
      if (pushToken) {
        // Best-effort token deactivation before switching account.
        await fetch(
          `${process.env.EXPO_PUBLIC_CONVEX_URL || ''}/api/mutation`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              path: 'notifications:unregisterPushToken',
              args: { token: pushToken },
            }),
          }
        ).catch(() => {});
      }
    } catch {}
    try {
      // Create a fresh anonymous account so app stays functional without restart
      const newAnonId = await createAnonMutation();
      await applyAccountSwitch(newAnonId, { previousId: oldUserId });
    } catch (error) {
      console.warn("Sign out failed to create new anonymous session:", error);
      // Clear storage so next app launch creates a fresh anon session
      await resetOfflineStateForAccountSwitch(null);
      resetOfflineMutationGuards();
      setActiveAccountId(null);
      setUserId(null);
      await safeStorage.removeItem("userId");
    }
  }, [userId, createAnonMutation, applyAccountSwitch]);

  const linkAccount = useCallback(async (id: Id<"users">) => {
    const previousId = userId ? String(userId) : null;
    const wasEphemeral =
      !!previousId && (previousId.startsWith('guest_') || user?.isAnonymous === true);
    await applyAccountSwitch(id, { previousId, carryOver: wasEphemeral });
  }, [userId, user?.isAnonymous, applyAccountSwitch]);

  const setLanguage = useCallback(async (lang: string) => {
    setPendingLanguage(lang);
    if (userId && !(typeof userId === 'string' && userId.startsWith('guest_'))) {
      try {
        await updateSettingsMutation({ userId, language: lang });
      } catch (e) {
        console.warn('Failed to update language', e);
      }
    }
  }, [userId, updateSettingsMutation]);

  const language = user?.language ?? pendingLanguage ?? "en";
  const notificationsEnabled = user?.notificationsEnabled ?? true;
  const isAnonymous = user ? (user.isAnonymous ?? false) : true;
  const userName = user?.name ?? null;
  const userEmail = user?.email ?? null;

  const value = useMemo<AuthContextType>(
    () => ({
      userId,
      user,
      isLoading,
      isAnonymous,
      language,
      notificationsEnabled,
      userName,
      userEmail,
      signIn,
      signOut,
      linkAccount,
      setLanguage,
    }),
    [
      userId,
      user,
      isLoading,
      isAnonymous,
      language,
      notificationsEnabled,
      userName,
      userEmail,
      signIn,
      signOut,
      linkAccount,
      setLanguage,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
