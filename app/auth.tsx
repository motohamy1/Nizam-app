import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, StatusBar, Alert } from 'react-native';
import { KeyboardAwareFormScrollView } from '@/components/keyboard';
import { useAction } from 'convex/react';
import { api } from '@/convex/_generated/api';
import useTheme from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { useTranslation } from '@/utils/i18n';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useRouter } from 'expo-router';

const AuthScreen = () => {
  const { colors, isDarkMode } = useTheme();
  const { userId: currentUserId, isAnonymous, linkAccount, language } = useAuth();
  const { t, isArabic } = useTranslation(language);
  const signUpMutation = useAction(api.authNode.signUp);
  const signInMutation = useAction(api.authNode.signIn);
  const router = useRouter();

  // Server sends error codes (ConvexError) so the UI can localize them.
  const AUTH_ERRORS: Record<string, { en: string; ar: string }> = {
    USER_EXISTS: {
      en: "An account with this email already exists. Try signing in instead.",
      ar: "يوجد حساب بهذا البريد بالفعل. جرّب تسجيل الدخول.",
    },
    INVALID_CREDENTIALS: {
      en: "Invalid email or password.",
      ar: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    },
    INVALID_EMAIL: {
      en: "Please enter a valid email address.",
      ar: "من فضلك أدخل بريدًا إلكترونيًا صحيحًا.",
    },
    WEAK_PASSWORD: {
      en: "Password must be at least 6 characters.",
      ar: "كلمة المرور لازم تكون 6 أحرف على الأقل.",
    },
    INVALID_NAME: {
      en: "Please enter your full name.",
      ar: "من فضلك أدخل الاسم الكامل.",
    },
    LEGACY_PASSWORD: {
      en: "This account uses an old password format. Update the app once to sign in, or sign up again with a new email.",
      ar: "الحساب ده معمول بنسخة قديمة. حدّث التطبيق مرة عشان تعرف تسجل دخول، أو اعمل حساب جديد بإيميل تاني.",
    },
  };

  const describeAuthError = (error: any): string => {
    // ConvexError payload arrives on `error.data`
    const code: string | undefined =
      typeof error?.data === 'string'
        ? error.data
        : typeof error?.message === 'string' && AUTH_ERRORS[error.message.split('\n')[0]]
          ? error.message.split('\n')[0]
          : undefined;

    if (code && AUTH_ERRORS[code]) {
      return isArabic ? AUTH_ERRORS[code].ar : AUTH_ERRORS[code].en;
    }
    return error?.message?.split('\n')[0] || (t.authFailed || "Authentication failed. Please try again.");
  };

  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);

  const handleAuth = async () => {
    if (!email.trim() || !password || (!isLogin && !name.trim())) {
      Alert.alert(t.missingFields || "Missing fields", t.fillAll || "Please fill in all required fields.");
      return;
    }
    if (password.length < 6) {
      Alert.alert(t.weakPassword || "Weak password", t.passwordLength || "Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      let userId: any;
      if (isLogin) {
        userId = await signInMutation({ email: email.trim(), password });
      } else {
        userId = await signUpMutation({
          email: email.trim(),
          password,
          name: name.trim(),
          anonymousId: (isAnonymous && currentUserId) ? currentUserId : undefined,
        });
      }

      if (!userId) {
        throw new Error("Authentication failed — no user ID returned.");
      }

      await linkAccount(userId);
      router.back();
    } catch (error: any) {
      Alert.alert(t.authError || "Authentication error", describeAuthError(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle={colors.statusBarStyle} />
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.topActions}>
          <TouchableOpacity onPress={() => router.back()} style={styles.closeBtn}>
             <Ionicons name="close" size={24} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
        <KeyboardAwareFormScrollView 
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 40 }]} 
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
            <View style={styles.header}>
              <View style={[styles.logoContainer, { backgroundColor: colors.primary, shadowColor: colors.text }]}>
                <Ionicons name="checkbox" size={40} color={colors.primaryText} />
              </View>
              <Text style={[styles.title, { color: colors.text }]}>
                {isLogin ? (isArabic ? 'مرحباً بعودتك' : 'Welcome Back') : (isArabic ? 'إنشاء حساب' : 'Create Account')}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                {isLogin ? (isArabic ? 'سجل الدخول لمزامنة مهامك' : 'Sign in to sync your tasks') : (isArabic ? 'ابدأ في تنظيم حياتك اليوم' : 'Start organizing your life today')}
              </Text>
            </View>
 
            <View style={styles.form}>
              {!isLogin && (
                <View style={[styles.inputGroup, isArabic && { alignItems: 'flex-end' }]}>
                  <Text style={[styles.label, { color: isDarkMode ? colors.text : colors.surfaceText }]}>{isArabic ? 'الاسم الكامل' : 'Full Name'}</Text>
                  <View style={[styles.inputWrapper, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: isArabic ? 'row-reverse' : 'row', shadowColor: colors.text }]}>
                    <Ionicons name="person-outline" size={20} color={colors.surfaceText + '60'} />
                    <TextInput
                      style={[styles.input, { color: colors.surfaceText }, isArabic && { textAlign: 'right' }]}
                      returnKeyType="next"
                      placeholder={isArabic ? "جون دو" : "John Doe"}
                      placeholderTextColor={colors.surfaceText + '40'}
                      value={name}
                      onChangeText={setName}
                    />
                  </View>
                </View>
              )}
 
              <View style={[styles.inputGroup, isArabic && { alignItems: 'flex-end' }]}>
                <Text style={[styles.label, { color: isDarkMode ? colors.text : colors.surfaceText }]}>{isArabic ? 'عنوان البريد الإلكتروني' : 'Email Address'}</Text>
                <View style={[styles.inputWrapper, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: isArabic ? 'row-reverse' : 'row' }]}>
                  <Ionicons name="mail-outline" size={20} color={colors.surfaceText + '60'} />
                  <TextInput
                    style={[styles.input, { color: colors.surfaceText, textAlign: 'left' }]}
                    placeholder="example@gmail.com"
                    placeholderTextColor={colors.surfaceText + '40'}
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                </View>
              </View>
 
              <View style={[styles.inputGroup, isArabic && { alignItems: 'flex-end' }]}>
                <Text style={[styles.label, { color: isDarkMode ? colors.text : colors.surfaceText }]}>{isArabic ? 'كلمة المرور' : 'Password'}</Text>
                <View style={[styles.inputWrapper, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: isArabic ? 'row-reverse' : 'row' }]}>
                  <Ionicons name="lock-closed-outline" size={20} color={colors.surfaceText + '60'} />
                  <TextInput
                    style={[styles.input, { color: colors.surfaceText, textAlign: 'left' }]}
                    placeholder="••••••••"
                    placeholderTextColor={colors.surfaceText + '40'}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                  />
                </View>
              </View>
 
              <TouchableOpacity 
                style={[styles.button, { backgroundColor: loading ? colors.border : colors.primary, shadowColor: colors.text }, loading && { opacity: 0.7 }]}
                onPress={handleAuth}
                disabled={loading}
                accessibilityRole="button"
                accessibilityState={{ disabled: loading, busy: loading }}
                accessibilityLabel={isLogin ? 'Sign in' : 'Create account'}
              >
                {loading ? (
                  <ActivityIndicator color={colors.surfaceText} />
                ) : (
                  <Text style={[styles.buttonText, { color: colors.primaryText }]}>{isLogin ? (isArabic ? 'تسجيل الدخول' : 'Sign in') : (isArabic ? 'إنشاء حساب' : 'Create account')}</Text>
                )}
              </TouchableOpacity>
 
              <View style={[styles.switchContainer, isArabic && { flexDirection: 'row-reverse' }]}>
                <Text style={[styles.switchText, { color: colors.textMuted }]}>
                  {isLogin ? (isArabic ? "ليس لديك حساب؟" : "Don't have an account?") : (isArabic ? "لديك حساب بالفعل؟" : "Already have an account?")}
                </Text>
                <TouchableOpacity onPress={() => setIsLogin(!isLogin)}>
                  <Text style={[styles.switchAction, { color: colors.primary }]}>
                    {isLogin ? (isArabic ? ' إنشاء حساب' : ' Sign Up') : (isArabic ? ' تسجيل دخول' : ' Sign In')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
        </KeyboardAwareFormScrollView>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  topActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 30,
    justifyContent: 'center',
    paddingVertical: 50,
  },
  header: {
    alignItems: 'center',
    marginBottom: 40,
  },
  logoContainer: {
    width: 80,
    height: 80,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 6,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  form: {
    width: '100%',
  },
  inputGroup: {
    marginBottom: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 8,
    marginLeft: 4,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 20,
    paddingHorizontal: 16,
    height: 56,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  input: {
    flex: 1,
    height: '100%',
    marginLeft: 12,
    fontSize: 16,
    fontWeight: '500',
    textAlignVertical: 'center',
  },
  button: {
    height: 56,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 5,
  },
  buttonText: {
    fontSize: 18,
    fontWeight: '800',
  },
  switchContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 24,
  },
  switchText: {
    fontSize: 15,
    fontWeight: '500',
  },
  switchAction: {
    fontSize: 15,
    fontWeight: '800',
  },
});

export default AuthScreen;
