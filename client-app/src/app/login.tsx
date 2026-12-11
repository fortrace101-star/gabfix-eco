import { Mail } from 'lucide-react-native';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { AuthScreen } from '@/components/auth/auth-screen';
import { GlassInput } from '@/components/auth/glass-input';
import { OrDivider } from '@/components/auth/or-divider';
import { PillButton } from '@/components/auth/pill-button';
import { SocialButton } from '@/components/auth/social-button';
import { Checkbox } from '@/components/ui/checkbox';
import { useGoogleSignIn } from '@/hooks/use-google-sign-in';
import { supportsNativeDriver } from '@/lib/animation';
import { login, requestOtp } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';
import { googleSignInUnavailableReason } from '@/lib/google-auth';
import {
  clearRememberedLogin,
  loadRememberedLogin,
  saveRememberedLogin,
} from '@/lib/remembered-login';
import { startSession } from '@/store/session';
import { auth, authSize, font } from '@/theme';
import { isPhoneOrEmail, isStrongEnoughPassword, normalisePhone } from '@/utils/validation';

type Errors = { identifier?: string; password?: string };

export default function LoginScreen() {
  const reducedMotion = useReducedMotion();
  const [shake] = useState(() => new Animated.Value(0));
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);
  const { signIn: signInWithGoogle, loading: googleLoading } = useGoogleSignIn();
  // A build without a secure random source cannot complete the PKCE flow, so say so
  // here instead of letting the button fail after the browser round trip.
  const googleUnavailable = googleSignInUnavailableReason();
  const submitted = useRef(false);

  // "Remember me" prefills the last identifier used on this device.
  useEffect(() => {
    let active = true;
    void loadRememberedLogin().then((saved) => {
      if (!active || !saved) return;
      setIdentifier((current) => current || saved);
      setRemember(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const phoneLike = identifier.trim().length > 0 && /^\+?[\d\s]+$/.test(identifier.trim());

  const shakeCard = () => {
    if (reducedMotion) return;
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 8, duration: 60, useNativeDriver: supportsNativeDriver }),
      Animated.timing(shake, { toValue: -8, duration: 60, useNativeDriver: supportsNativeDriver }),
      Animated.timing(shake, { toValue: 8, duration: 60, useNativeDriver: supportsNativeDriver }),
      Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: supportsNativeDriver }),
    ]).start();
  };

  const validate = (): boolean => {
    const next: Errors = {};
    if (!isPhoneOrEmail(identifier)) {
      next.identifier = 'Enter a valid phone number or email';
    }
    if (!isStrongEnoughPassword(password)) {
      next.password = 'Password must be at least 8 characters';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const logIn = async () => {
    if (loading || submitted.current) return;
    if (!validate()) {
      shakeCard();
      return;
    }
    submitted.current = true;
    setLoading(true);
    try {
      const trimmedIdentifier = identifier.trim();
      const session = await login({ identifier: trimmedIdentifier, password });
      await startSession(session, { remember });
      if (remember) await saveRememberedLogin(trimmedIdentifier);
      else await clearRememberedLogin();
      router.replace('/welcome-back');
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : 'Could not sign in. Check your details and try again.';
      setErrors((current) => ({ ...current, password: message }));
      shakeCard();
    } finally {
      setLoading(false);
      submitted.current = false;
    }
  };

  const loginWithCode = async () => {
    if (!isPhoneOrEmail(identifier) || !/^\d+$/.test(identifier.replace(/\D/g, ''))) {
      setErrors((current) => ({
        ...current,
        identifier: 'Enter your phone number to get a code by SMS',
      }));
      shakeCard();
      return;
    }
    const phone = normalisePhone(identifier);
    try {
      const otp = await requestOtp({ phone });
      router.push({
        pathname: '/otp',
        params: {
          phone,
          otpLength: String(otp.otpLength ?? 4),
          ...(otp.debugCode ? { debugCode: otp.debugCode } : {}),
        },
      });
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Could not send the code. Try again.';
      setErrors((current) => ({ ...current, identifier: message }));
      shakeCard();
    }
  };

  return (
          <AuthScreen
        blobs={[]}
        loading={loading || googleLoading}
      contentTop={84}
      footer={
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Create account"
          onPress={() => router.push('/sign-up')}
          style={styles.footer}>
          <Text style={styles.footerText} maxFontSizeMultiplier={1.3}>
            Don&apos;t have an account? <Text style={styles.accentLink}>Sign up</Text>
          </Text>
        </Pressable>
      }>
      <Text style={styles.hey} maxFontSizeMultiplier={1.3}>
        Hey,
      </Text>
      <Text style={styles.lets} maxFontSizeMultiplier={1.3}>
        Let&apos;s Sign In!
      </Text>

      <Animated.View style={[styles.form, { transform: [{ translateX: shake }] }]}>
        <GlassInput
          value={identifier}
          onChangeText={(value) => {
            setIdentifier(value);
            setErrors((current) => ({ ...current, identifier: undefined }));
          }}
          placeholder="Email or Phone"
          icon={Mail}
          prefix={phoneLike ? '+256' : undefined}
          keyboardType={phoneLike ? 'phone-pad' : 'email-address'}
          autoCapitalize="none"
          autoComplete="username"
          textContentType="username"
          returnKeyType="next"
          error={errors.identifier}
        />

        <GlassInput
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setErrors((current) => ({ ...current, password: undefined }));
          }}
          placeholder="Password"
          secure
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="done"
          onSubmitEditing={logIn}
          error={errors.password}
        />

        <View style={styles.optionsRow}>
          <Checkbox
            tone="onColor"
            compact
            checked={remember}
            onChange={setRemember}
            label="Remember me"
          />
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Forgot password"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 0 }}
            onPress={() => router.push('/forgot-password')}>
            <Text style={styles.forgot} maxFontSizeMultiplier={1.3}>
              Forgot Password?
            </Text>
          </Pressable>
        </View>
      </Animated.View>

      <PillButton label="Login" onPress={logIn} style={styles.primary} />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Use SMS code"
        hitSlop={8}
        onPress={loginWithCode}
        style={styles.smsLink}>
        <Text style={styles.smsLabel} maxFontSizeMultiplier={1.3}>
          Use SMS code
        </Text>
      </Pressable>

      <OrDivider label="Or Login With" style={styles.divider} />

      <SocialButton
        label="Continue with Google"
        onPress={() => void signInWithGoogle()}
        disabled={googleUnavailable !== null}
        style={styles.social}
      />
      {googleUnavailable ? (
        <Text style={styles.socialNote} maxFontSizeMultiplier={1.3}>
          {googleUnavailable}
        </Text>
      ) : null}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  hey: {
    fontFamily: font.poppinsBold,
    fontSize: 28,
    lineHeight: 34,
    color: auth.text,
  },
  lets: {
    marginTop: 4,
    fontFamily: font.poppinsSemi,
    fontSize: 22,
    lineHeight: 28,
    color: auth.textSoft,
  },
  form: { marginTop: 28, gap: authSize.gap },
  optionsRow: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  forgot: {
    fontFamily: font.poppins,
    fontSize: 12,
    lineHeight: 18,
    color: auth.text,
  },
  primary: { marginTop: 20 },
  smsLink: {
    height: 32,
    marginTop: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smsLabel: {
    fontFamily: font.poppins,
    fontSize: 12,
    lineHeight: 18,
    color: auth.text,
    textDecorationLine: 'underline',
  },
  divider: { marginTop: 16 },
  social: { marginTop: 16 },
  socialNote: {
    marginTop: 8,
    fontFamily: font.poppins,
    fontSize: 12,
    lineHeight: 18,
    color: auth.text,
    textAlign: 'center',
  },
  footer: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  footerText: {
    fontFamily: font.poppins,
    fontSize: 12,
    lineHeight: 18,
    color: auth.textSoft,
  },
  accentLink: {
    fontFamily: font.poppinsSemi,
    color: auth.accent,
  },
});
