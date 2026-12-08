import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AuthScreen } from '@/components/auth/auth-screen';
import { GlassInput } from '@/components/auth/glass-input';
import { PillButton } from '@/components/auth/pill-button';
import { CodeInput } from '@/components/auth/code-input';
import { auth, authSize, font } from '@/theme';
import { normalisePhone } from '@/utils/validation';
import { requestOtp, verifyOtp, requestMePhone, verifyMePhone, type MePhoneRequestResponse, type MePhoneVerifyResponse } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';
import { updateSessionUser } from '@/store/session';

export default function AddPhoneScreen() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'enter' | 'code' | 'verify'>('enter');
  const [debugCode, setDebugCode] = useState<string | undefined>();
  const [errors, setErrors] = useState<{ phone?: string; code?: string }>({});
  const [loading, setLoading] = useState(false);
  const [otpPayload, setOtpPayload] = useState<{ phone: string } | null>(null);
  const codeLength = 4;

  const handlePhoneSubmit = async () => {
    if (!phone.trim()) {
      setErrors((e) => ({ ...e, phone: 'Enter your phone number' }));
      return;
    }
    const normalized = normalisePhone(phone);
    if (!/^\+?07[0-9]{8}$/.test(normalized)) {
      setErrors((e) => ({ ...e, phone: 'Enter a valid 07… number' }));
      return;
    }
    setLoading(true);
    try {
      const otp = await requestMePhone({ phone: normalized });
      setOtpPayload({ phone: normalized });
      setDebugCode(otp.debugCode);
      setStep('code');
      setErrors((e) => ({ ...e, phone: undefined }));
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Could not send code. Try again.';
      if (error instanceof ApiError && error.code === 'phone_in_use') {
        setErrors((e) => ({ ...e, phone: 'That number is already on another Gabfix account. Sign in with it instead.' }));
      } else {
        setErrors((e) => ({ ...e, phone: message }));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCodeSubmit = async () => {
    if (!code.trim() || code.length !== codeLength) return;
    if (!otpPayload) return;
    setLoading(true);
    try {
      const result = await verifyMePhone({ phone: otpPayload.phone, code: code.trim() });
      updateSessionUser({ phone: result.phone });
      setStep('verify');
      // navigate to home after brief delay
      await new Promise((r) => setTimeout(r, 600));
      router.replace('/home' as any);
    } catch (error) {
      setErrors((e) => ({ ...e, code: error instanceof ApiError ? error.message : 'That code is not right. Try again.' }));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScreen
      blobs={[]}
      loading={loading || step === 'code'}
      contentTop={40}
      footer={
        step === 'code' && __DEV__ && debugCode ? (
          <Text style={styles.debugHint}>
            Debug code: {debugCode}
          </Text>
        ) : undefined
      }>
      <Text style={styles.hey} maxFontSizeMultiplier={1.3}>
        {step === 'enter' ? 'Add your phone number' : 'Enter the code'}
      </Text>
      <Text style={styles.lets} maxFontSizeMultiplier={1.3}>
        {step === 'enter'
          ? 'We’ll send a 4-digit code so you can sign in later.'
          : 'Check your SMS and enter the code below.'}
      </Text>

      <View style={styles.form}>
        {step === 'enter' && (
          <>
            <GlassInput
              value={phone}
              onChangeText={(v) => {
                setPhone(v);
                setErrors((e) => ({ ...e, phone: undefined }));
              }}
              placeholder="0772 123 456"
              keyboardType="number-pad"
              maxLength={10}
              autoComplete="tel"
              textContentType="telephoneNumber"
              error={errors.phone}
              onSubmitEditing={handlePhoneSubmit}
            />
            <PillButton label="Send code" onPress={handlePhoneSubmit} style={styles.primary} />
            <PillButton
              label="Not now"
              variant="outline"
              showArrow={false}
              onPress={() => router.replace('/home' as any)}
              style={styles.skip}
            />
          </>
        )}

        {step === 'code' && (
          <>
            <CodeInput
              value={code}
              onChangeText={setCode}
              codeLength={codeLength}
              error={errors.code}
              onComplete={handleCodeSubmit}
            />
            <PillButton
              label="Verify"
              onPress={handleCodeSubmit}
              disabled={code.length !== codeLength}
              style={styles.primary}
            />
          </>
        )}

        {step === 'verify' && (
          <View style={styles.successWrap}>
            <Text style={styles.successText} maxFontSizeMultiplier={1.3}>
              Phone verified! Redirecting…
            </Text>
          </View>
        )}
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  skip: { marginTop: 4 },
  hey: {
    fontFamily: font.poppinsBold,
    fontSize: 28,
    lineHeight: 34,
    color: auth.text,
  },
  lets: {
    marginTop: 4,
    fontFamily: font.poppinsSemi,
    fontSize: 20,
    lineHeight: 26,
    color: auth.textSoft,
  },
  form: { marginTop: 24, gap: authSize.gap },
  primary: { marginTop: 16 },
  debugHint: {
    fontFamily: font.poppins,
    fontSize: 12,
    lineHeight: 16,
    color: auth.textSoft,
    textAlign: 'center',
    marginTop: 8,
  },
  successWrap: { alignItems: 'center', marginTop: 20 },
  successText: {
    fontFamily: font.poppinsSemi,
    fontSize: 18,
    lineHeight: 24,
    color: auth.accent,
  },
});
