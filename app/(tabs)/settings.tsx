import { StatusBar } from 'expo-status-bar';
import ScreenBackground from '@/components/ScreenBackground';
import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, TouchableWithoutFeedback, Switch, Platform, Modal, TextInput, Image, ActivityIndicator } from 'react-native';
import { Alert } from '@/utils/appAlert';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import useTheme from '@/hooks/useTheme';
import { BAR_WIDGET_COLOR, COLOR_DARK_PURPLE } from '@/components/home/HomeTopWidget';
import { createSettingsStyles } from '@/assets/styles/settings.styles';
import { api } from '@/convex/_generated/api';
import { useOfflineQuery } from '@/hooks/useOfflineQuery';
import { useAuth } from '@/hooks/useAuth';
import { useMutation } from 'convex/react';
import { useOfflineMutation } from '@/hooks/useOfflineMutation';
import { useRouter } from 'expo-router';
import { useTranslation } from '@/utils/i18n';
import * as ImagePicker from 'expo-image-picker';
import { useScreenGuide } from '@/hooks/useScreenGuide';
import ScreenGuide from '@/components/ScreenGuide';
import type { GuideTip } from '@/components/ScreenGuide';
import { getNotificationSound, setNotificationSound, SOUND_META, NotificationSound } from '@/utils/soundPreferences';
import {
  resetNotificationsForAccountSwitch,
  updateNotificationSoundPreference,
} from '@/utils/notifications';
import {
  DEFAULT_NOTIFICATION_PREFS,
  loadNotificationPrefs,
  saveNotificationPrefs,
  type NotificationCategoryPrefs,
} from '@/utils/notificationPreferences';
import {
  getAndroidExactAlarmStatus,
  openAndroidExactAlarmSettings,
} from '@/utils/notifeeBridge';
import ScreenTopWidget from '@/components/ScreenTopWidget';
import { KeyboardBottomInset, KeyboardModalSheet } from '@/components/keyboard';
import { resolveAuthErrorMessage } from '@/utils/authErrors';

const Settings = () => {
  const { colors, isDarkMode, toggleDarkMode } = useTheme();
  const { userId, signOut, isAnonymous, language } = useAuth();
  const { t, isArabic } = useTranslation(language);
  const styles = React.useMemo(() => createSettingsStyles(colors, isArabic), [colors, isArabic]);
  const router = useRouter();
  const { showGuide, dismissGuide } = useScreenGuide('settings');

  const settingsTips: GuideTip[] = isArabic ? [
    { icon: 'person-circle-outline', title: 'ملفك الشخصي', description: 'اضغط على صورتك لتغييرها، أو اضغط على أيقونة القلم لتعديل اسمك.', accentColor: colors.primary },
    { icon: 'moon-outline', title: 'الوضع الداكن', description: 'فعّل الوضع الداكن لراحة عينيك في الإضاءة المنخفضة.', accentColor: colors.warning },
    { icon: 'language-outline', title: 'تغيير اللغة', description: 'بدّل بين العربية والإنجليزية من إعدادات التفضيلات.', accentColor: colors.success },
  ] : [
    { icon: 'person-circle-outline', title: 'Your Profile', description: 'Tap your photo to change it, or tap the edit icon to update your name.', accentColor: colors.primary },
    { icon: 'moon-outline', title: 'Dark Mode', description: 'Toggle dark mode for a comfortable experience in low light.', accentColor: colors.warning },
    { icon: 'language-outline', title: 'Switch Language', description: 'Switch between Arabic and English from the Preferences section.', accentColor: colors.success },
  ];
  
  const isLocalGuest = typeof userId === 'string' && userId.startsWith('guest_');
  const userSettings = useOfflineQuery<any>('auth.getUserSettings', api.auth.getUserSettings, (userId && !isLocalGuest) ? { userId } : "skip");
  const updateSettings = useOfflineMutation(api.auth.updateSettings, "auth:updateSettings");
  const generateUploadUrl = useMutation(api.auth.generateUploadUrl);
  const updateProfilePicture = useMutation(api.auth.updateProfilePicture);

  const [isEditModalVisible, setIsEditModalVisible] = React.useState(false);
  const [editName, setEditName] = React.useState('');
  const [editEmail, setEditEmail] = React.useState('');
  const [isUploading, setIsUploading] = React.useState(false);
  const [isSoundModalVisible, setIsSoundModalVisible] = React.useState(false);
  const [notificationSound, setNotificationSoundState] = React.useState<NotificationSound>('default');
  const [notifPrefs, setNotifPrefs] = React.useState<NotificationCategoryPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [exactAlarmGranted, setExactAlarmGranted] = React.useState(true);
  const [exactAlarmSupported, setExactAlarmSupported] = React.useState(false);

  React.useEffect(() => {
    getNotificationSound().then(setNotificationSoundState);
    loadNotificationPrefs(userId).then(setNotifPrefs);
    getAndroidExactAlarmStatus().then((st) => {
      setExactAlarmSupported(st.supported);
      setExactAlarmGranted(st.granted);
    });
  }, [userId]);

  const handleCategoryToggle = async (
    key: 'timers' | 'reminders' | 'dailyNudges' | 'streakRescue' | 'prayerQuietMode'
  ) => {
    const next = await saveNotificationPrefs({ [key]: !notifPrefs[key] }, userId);
    setNotifPrefs(next);
    if (userId && !isLocalGuest) {
      try {
        await updateSettings({
          userId,
          notificationPreferences: {
            timers: next.timers,
            reminders: next.reminders,
            dailyNudges: next.dailyNudges,
            streakRescue: next.streakRescue,
            prayerQuietMode: next.prayerQuietMode,
            quietHoursStart: next.quietHoursStart,
            quietHoursEnd: next.quietHoursEnd,
          },
        } as any);
      } catch {}
    }
  };

  const handleSoundChange = async (sound: NotificationSound) => {
    await setNotificationSound(sound);
    setNotificationSoundState(sound);
    await updateNotificationSoundPreference(sound);
    if (userId && !isLocalGuest && !isAnonymous) {
      try {
        await updateSettings({ userId, notificationSound: sound } as any);
      } catch(e) {}
    }
    setIsSoundModalVisible(false);
  };

  React.useEffect(() => {
    if (userSettings) {
      setEditName(userSettings.name || '');
      setEditEmail(userSettings.email || '');
    }
  }, [userSettings]);

  const handleUpdateProfile = async () => {
    if (!userId || isAnonymous) return;
    try {
      await updateSettings({
        userId,
        name: editName,
        email: editEmail
      });
      setIsEditModalVisible(false);
      Alert.alert("Success", "Profile updated successfully");
    } catch (e: any) {
      Alert.alert(t.authError || "Error", resolveAuthErrorMessage(e, t));
    }
  };

  const handlePickImage = async () => {
    if (!userId || isAnonymous) return;
    
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Denied', 'We need camera roll permissions to change your profile picture.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
    });

    if (!result.canceled) {
      await uploadImage(result.assets[0].uri);
    }
  };

  const uploadImage = async (uri: string) => {
    setIsUploading(true);
    try {
      const postUrl = await generateUploadUrl();
      const response = await fetch(uri);
      const blob = await response.blob();
      
      const result = await fetch(postUrl, {
        method: "POST",
        headers: { "Content-Type": blob.type },
        body: blob,
      });
      const { storageId } = await result.json();
      
      await updateProfilePicture({ userId: userId!, storageId });
      Alert.alert("Success", "Profile picture updated");
    } catch (e) {
      console.error(e);
      Alert.alert("Error", "Failed to upload image");
    } finally {
      setIsUploading(false);
    }
  };

  const todos = useOfflineQuery<any[]>('todos', api.todos.get, userId ? { userId } : "skip") || [];
  const projects = useOfflineQuery<any[]>('projects.getCategories', api.projects.getCategories, userId ? { userId } : "skip") || [];

  const handleToggleNotifications = async () => {
    if (!userId || isLocalGuest || !userSettings) return;
    const nextEnabled = !userSettings.notificationsEnabled;
    const next = await saveNotificationPrefs({ enabled: nextEnabled }, userId);
    setNotifPrefs(next);
    if (!nextEnabled) {
      await resetNotificationsForAccountSwitch(userId);
    }
    await updateSettings({
      userId,
      notificationsEnabled: nextEnabled,
    });
  };

  const handleToggleLanguage = async () => {
    if (!userId || isLocalGuest || !userSettings) return;
    const newLang = userSettings.language === 'en' ? 'ar' : 'en';
    await updateSettings({
      userId,
      language: newLang
    });
  };

  const SettingItem = ({ icon, label, value, type = 'chevron', color, onPress, status }: any) => (
    <TouchableOpacity 
      style={styles.settingRow} 
      onPress={onPress} 
      activeOpacity={0.97}
      disabled={type === 'switch' && status === undefined}
    >
      <View style={[styles.settingIconWrap, { backgroundColor: color + '14' }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <Text style={[styles.settingLabel, isArabic && { textAlign: 'right' }]}>{label}</Text>
      {value && <Text style={styles.settingValue}>{value}</Text>}
      {type === 'chevron' && <Ionicons name={isArabic ? "chevron-back" : "chevron-forward"} size={16} color={colors.textMuted} style={styles.settingChevron} />}
      {type === 'switch' && (
        <Switch 
          value={status ?? isDarkMode} 
          onValueChange={onPress || toggleDarkMode}
          trackColor={{ false: colors.border, true: colors.primary + '50' }}
          thumbColor={(status ?? isDarkMode) ? colors.primary : colors.surface}
        />
      )}
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <StatusBar style="dark" />
      <View style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <ScreenTopWidget
            backgroundColor={BAR_WIDGET_COLOR}
            showTexture={false}
            bottomPadding={18}
            overscrollFill
            style={{ marginHorizontal: -16, marginBottom: 24 }}
          >
            <Animated.View entering={FadeInDown.duration(500)} style={[styles.header, { paddingTop: 2, paddingBottom: 10 }]}>
              <Text style={[styles.headerTitle, { color: COLOR_DARK_PURPLE }, isArabic && { textAlign: 'right' }]}>
                {t.settings}
              </Text>
            </Animated.View>

            {/* Profile Section */}
            <Animated.View entering={FadeInUp.duration(600).delay(100)} style={{ paddingHorizontal: 20, paddingTop: 4 }}>
              <View style={styles.profileRow}>
                <TouchableOpacity 
                  style={styles.avatarContainer}
                  onPress={handlePickImage}
                  disabled={isUploading}
                >
                  {isUploading ? (
                    <ActivityIndicator color={COLOR_DARK_PURPLE} />
                  ) : userSettings?.profilePictureUrl ? (
                    <Image
                      source={{ uri: userSettings.profilePictureUrl }}
                      style={[styles.avatar, { borderColor: 'rgba(24, 4, 43, 0.22)' }]}
                    />
                  ) : (
                    <View
                      style={[
                        styles.avatar,
                        {
                          justifyContent: 'center',
                          alignItems: 'center',
                          backgroundColor: 'rgba(24, 4, 43, 0.08)',
                          borderColor: 'rgba(24, 4, 43, 0.14)',
                        },
                      ]}
                    >
                      <Ionicons name="person" size={36} color={COLOR_DARK_PURPLE} />
                    </View>
                  )}
                  <View
                    style={[
                      styles.avatarEditButton,
                      { backgroundColor: COLOR_DARK_PURPLE, borderColor: BAR_WIDGET_COLOR },
                    ]}
                  >
                    <Ionicons name="camera" size={14} color="#FFFFFF" />
                  </View>
                </TouchableOpacity>
                <View style={[styles.profileInfo, isArabic && { alignItems: 'flex-end' }]}>
                  <Text style={[styles.profileName, { color: COLOR_DARK_PURPLE }]}>
                    {isAnonymous ? t.guest : (userSettings?.name || '...')}
                  </Text>
                  <Text style={[styles.profileEmail, { color: 'rgba(24, 4, 43, 0.72)' }]}>
                    {isAnonymous ? t.signInToSync : (userSettings?.email || '...')}
                  </Text>
                </View>
                {isAnonymous ? (
                  <TouchableOpacity
                    style={[
                      styles.profileEditBtn,
                      {
                        backgroundColor: 'rgba(24, 4, 43, 0.08)',
                        borderColor: 'rgba(24, 4, 43, 0.14)',
                      },
                    ]}
                    onPress={() => router.push('/auth')}
                  >
                    <Ionicons name={isArabic ? "log-in" : "log-in-outline"} size={24} color={COLOR_DARK_PURPLE} />
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[
                      styles.profileEditBtn,
                      {
                        backgroundColor: 'rgba(24, 4, 43, 0.08)',
                        borderColor: 'rgba(24, 4, 43, 0.14)',
                      },
                    ]}
                    onPress={() => setIsEditModalVisible(true)}
                  >
                    <Ionicons name="create-outline" size={20} color={COLOR_DARK_PURPLE} />
                  </TouchableOpacity>
                )}
              </View>
            </Animated.View>
          </ScreenTopWidget>

          {/* Profile Edit Modal */}
          <KeyboardModalSheet
            variant="sheet"
            visible={isEditModalVisible}
            onClose={() => setIsEditModalVisible(false)}
          >
            <View style={[styles.modalContent, { maxHeight: '100%', width: '100%', flexShrink: 1, paddingBottom: 0 }]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Edit Profile</Text>
                <TouchableOpacity onPress={() => setIsEditModalVisible(false)}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <KeyboardBottomInset closedPadding={24} openedPadding={16}>
                  <View style={styles.modalBody}>
                    <Text style={styles.inputLabel}>Display Name</Text>
                    <TextInput 
                      style={styles.textInput} 
                      value={editName} 
                      onChangeText={setEditName}
                      placeholder="Enter your name"
                      placeholderTextColor={colors.textMuted}
                    />
                    
                    <Text style={styles.inputLabel}>Email Address</Text>
                    <TextInput 
                      style={styles.textInput} 
                      value={editEmail} 
                      onChangeText={setEditEmail}
                      placeholder="Enter your email"
                      placeholderTextColor={colors.textMuted}
                      autoCapitalize="none"
                      keyboardType="email-address"
                    />
                    
                    <TouchableOpacity style={styles.saveButton} onPress={handleUpdateProfile}>
                      <Text style={styles.saveButtonText}>Save Changes</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.cancelButton} onPress={() => setIsEditModalVisible(false)}>
                      <Text style={styles.cancelButtonText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </KeyboardBottomInset>
              </ScrollView>
            </View>
          </KeyboardModalSheet>

          {/* Sound Selection Modal */}
          <Modal visible={isSoundModalVisible} animationType="slide" transparent onRequestClose={() => setIsSoundModalVisible(false)}>
            <TouchableWithoutFeedback onPress={() => setIsSoundModalVisible(false)}>
              <View style={styles.modalOverlay}>
                <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
                <Text style={styles.modalTitle}>{isArabic ? 'اختر النغمة' : 'Select Sound'}</Text>
                
                <TouchableOpacity
                  style={[styles.soundOption, notificationSound === 'default' && styles.soundOptionActive]}
                  onPress={() => handleSoundChange('default')}
                >
                  <Ionicons name="notifications-outline" size={22} color={notificationSound === 'default' ? colors.primary : colors.textMuted} />
                  <Text style={styles.soundOptionLabel}>{isArabic ? 'أصوات مخصصة لكل نوع (موصى به)' : 'Curated per-type sounds (recommended)'}</Text>
                  {notificationSound === 'default' && <Ionicons name="checkmark-circle" size={22} color={colors.primary} />}
                </TouchableOpacity>

                {SOUND_META.map((s) => (
                  <TouchableOpacity
                    key={s.file}
                    style={[styles.soundOption, notificationSound === s.file && styles.soundOptionActive]}
                    onPress={() => handleSoundChange(s.file)}
                  >
                    <Ionicons name="musical-note-outline" size={22} color={notificationSound === s.file ? colors.primary : colors.textMuted} />
                    <Text style={styles.soundOptionLabel}>
                      {isArabic ? s.labelAr : s.labelEn} — {isArabic ? s.purposeAr : s.purposeEn}
                    </Text>
                    {notificationSound === s.file && <Ionicons name="checkmark-circle" size={22} color={colors.primary} />}
                  </TouchableOpacity>
                ))}

                <TouchableOpacity style={styles.cancelButton} onPress={() => setIsSoundModalVisible(false)}>
                  <Text style={styles.cancelButtonText}>{t.cancel || 'Cancel'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableWithoutFeedback>
          </Modal>

          {/* Preferences */}
          <Animated.View entering={FadeInUp.duration(600).delay(200)} style={styles.sectionGroup}>
            <Text style={[styles.sectionGroupLabel, isArabic && { textAlign: 'right' }]}>
              {t.preferences}
            </Text>
            <View style={styles.card}>
              <SettingItem 
                icon="moon-outline" 
                label={t.darkMode} 
                type="switch" 
                color={colors.primary} 
                onPress={toggleDarkMode}
                status={isDarkMode}
              />
              <View style={styles.settingRowDivider} />
              <SettingItem 
                icon="notifications-outline" 
                label={t.notifications} 
                type="switch"
                status={userSettings?.notificationsEnabled ?? notifPrefs.enabled}
                onPress={handleToggleNotifications}
                color={colors.danger} 
              />
              {userSettings?.notificationsEnabled !== false && (
                <>
                  <View style={styles.settingRowDivider} />
                  <SettingItem
                    icon="timer-outline"
                    label={isArabic ? 'مؤقتات المهام' : 'Task Timers'}
                    type="switch"
                    status={notifPrefs.timers}
                    onPress={() => handleCategoryToggle('timers')}
                    color={colors.primary}
                  />
                  <View style={styles.settingRowDivider} />
                  <SettingItem
                    icon="alarm-outline"
                    label={isArabic ? 'التذكيرات والمواعيد' : 'Reminders & Deadlines'}
                    type="switch"
                    status={notifPrefs.reminders}
                    onPress={() => handleCategoryToggle('reminders')}
                    color={colors.warning}
                  />
                  <View style={styles.settingRowDivider} />
                  <SettingItem
                    icon="sparkles-outline"
                    label={isArabic ? 'تنبيهات ذكية متكيفة' : 'Smart Daily Nudges'}
                    type="switch"
                    status={notifPrefs.dailyNudges}
                    onPress={() => handleCategoryToggle('dailyNudges')}
                    color={colors.success}
                  />
                  <View style={styles.settingRowDivider} />
                  <SettingItem
                    icon="flame-outline"
                    label={isArabic ? 'حماية السلسلة اليومية' : 'Streak Rescue'}
                    type="switch"
                    status={notifPrefs.streakRescue}
                    onPress={() => handleCategoryToggle('streakRescue')}
                    color={colors.danger}
                  />
                  <View style={styles.settingRowDivider} />
                  <SettingItem
                    icon="moon-outline"
                    label={isArabic ? 'هدوء أوقات الصلاة' : 'Prayer Quiet Shield'}
                    type="switch"
                    status={notifPrefs.prayerQuietMode}
                    onPress={() => handleCategoryToggle('prayerQuietMode')}
                    color={colors.primary}
                  />
                </>
              )}
              {Platform.OS === 'android' && exactAlarmSupported && !exactAlarmGranted && (
                <>
                  <View style={styles.settingRowDivider} />
                  <SettingItem
                    icon="time-outline"
                    label={isArabic ? 'دقة توقيت المنبهات' : 'Enable Exact Timing'}
                    value={isArabic ? 'موصى به' : 'Fix'}
                    onPress={() => openAndroidExactAlarmSettings()}
                    color={colors.danger}
                  />
                </>
              )}
              <View style={styles.settingRowDivider} />
              <SettingItem
                icon="pulse-outline"
                label={isArabic ? 'فحص الإشعارات' : 'Notification Inspector'}
                onPress={() => router.push('/notification-inspector' as any)}
                color={colors.primary}
              />
              <View style={styles.settingRowDivider} />
              <SettingItem 
                icon="musical-notes-outline" 
                label={isArabic ? 'نغمة الإشعار' : 'Notification Sound'}
                value={notificationSound === 'default' ? (isArabic ? 'مخصصة لكل نوع' : 'Per-type') : (SOUND_META.find(s => s.file === notificationSound)?.[isArabic ? 'labelAr' : 'labelEn'] ?? (isArabic ? 'مخصصة' : 'Custom'))}
                onPress={() => setIsSoundModalVisible(true)}
                color={colors.warning} 
              />
              <View style={styles.settingRowDivider} />
              <SettingItem 
                icon="language-outline" 
                label={t.language} 
                value={isArabic ? 'العربية' : 'English'}
                onPress={handleToggleLanguage}
                color={colors.success} 
              />
            </View>
          </Animated.View>

          {/* Statistics */}
          <Animated.View entering={FadeInUp.duration(600).delay(300)} style={styles.sectionGroup}>
            <Text style={[styles.sectionGroupLabel, isArabic && { textAlign: 'right' }]}>
              {t.statistics}
            </Text>
            <View style={styles.statsGrid}>
              <View style={styles.statCard}>
                <Text style={styles.statValue}>{todos.length}</Text>
                <Text style={styles.statLabel}>{t.totalTasks}</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={[styles.statValue, { color: colors.success }]}>
                  {todos.filter((t: any) => t.status === 'done').length}
                </Text>
                <Text style={styles.statLabel}>{t.completed}</Text>
              </View>
            </View>
            <View style={styles.statsGrid}>
              <View style={styles.statCard}>
                <Text style={styles.statValue}>{projects.length}</Text>
                <Text style={styles.statLabel}>{t.activeWorkspaces}</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={[styles.statValue, { color: colors.primary }]}>
                  {todos.length > 0 
                    ? Math.round((todos.filter((t: any) => t.status === 'done').length / todos.length) * 100) 
                    : 0}%
                </Text>
                <Text style={styles.statLabel}>{t.completionRate}</Text>
              </View>
            </View>
          </Animated.View>

          {/* Utility */}
          <Animated.View entering={FadeInUp.duration(600).delay(400)} style={styles.sectionGroup}>
            <Text style={[styles.sectionGroupLabel, isArabic && { textAlign: 'right' }]}>
              {t.project}
            </Text>
            <View style={styles.card}>
              <SettingItem 
                icon="shield-checkmark-outline" 
                label={t.privacy} 
                color={colors.success} 
              />
              <View style={styles.settingRowDivider} />
              <SettingItem 
                icon="help-circle-outline" 
                label={t.help} 
                color={colors.warning} 
              />
              <View style={styles.settingRowDivider} />
              <SettingItem 
                icon="information-circle-outline" 
                label={t.about} 
                color={colors.primary} 
              />
            </View>
            
            <TouchableOpacity style={[styles.logoutButton, { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 }]} onPress={signOut}>
              <Ionicons name="log-out-outline" size={20} color={colors.danger} />
              <Text style={styles.logoutText}>{t.logout}</Text>
            </TouchableOpacity>
          </Animated.View>

          <Text style={styles.versionText}>VERSION 1.0.4 (BETA)</Text>
        </ScrollView>
      </View>

      <ScreenGuide visible={showGuide} tips={settingsTips} onDismiss={dismissGuide} isArabic={isArabic} />
    </View>
  );
};

export default Settings;