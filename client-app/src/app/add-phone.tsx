import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AuthScreen } from '@/components/auth/auth-screen';
import { GlassInput } from '@/components/auth/glass-input';
import { PillButton } from '@/components/auth/pill-button';
import { CodeInput } from '@/components/auth/code-input';
import { auth, authSize, font } from '@/theme';
import { normalisePhone } from '@/utils/validation';
import {
  requestMePhone,
  verifyMePhone,
  requestPhoneProof,
  verifyPhoneProof,
  type MePhoneRequestResponse,
} from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';
import { endSession, updateSessionUser, useAuthUser } from '@/store/session';

const DEFAULT_CODE_LENGTH = 4;

const messageFor = (error: unknown, fallback: string): string => {
  if (!(error instanceof ApiError)) return fallback;
  switch (error.code) {
    case 'phone_in_use':
      return 'That number is already on another Gabfix account. Sign in with it instead.';
    case 'already_verified':
      return 'This number is already verified.';
    case 'proof_required':
      return 'Confirm your current number first.';
    case 'otp_throttled':
      return 'Wait a moment before asking for another code.';
    case 'too_many_attempts':
      return 'Too many tries. Ask for a new code.';
    case 'code_expired':
      return 'That code has expired. Ask for a new one.';
    case 'invalid_code':
      return "That code isn't right. Check the SMS and try again.";
    default:
      return error.message || fallback;
  }
};

/**
 * The verify screen. It is a gate, not a suggestion: a customer whose number is not
 * verified cannot reach Home, so there is no "Not now" and the only exit is signing out.
 * `?mode=change` runs the proof step first (code to the number on file), then the new
 * number, because a stolen session must not be able to move the recovery number.
 */
export default function AddPhoneScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const changing = params.mode === 'change';
  const user = useAuthUser();

  const [phone, setPhone] = useState(user?.phone ?? '');
  const [code, setCode] = useState('');
  const [proofCode, setProofCode] = useState('');
  const [proofToken, setProofToken] = useState<string | undefined>();
  const [step, setStep] = useState<'proof' | 'phone' | 'code' | 'done'>(changing ? 'proof' : 'phone');
  const [codeLength, setCodeLength] = useState(DEFAULT_CODE_LENGTH);
  const [debugCode, setDebugCode] = useState<string | undefined>();
  const [errors, setErrors] = useState<{ phone?: string; code?: string }>({});
  const [loading, setLoading] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    timer.current = setInterval(() => setResendIn((value) => Math.max(0, value - 1)), 1000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [resendIn > 0]);

  const applyRequest = (response: MePhoneRequestResponse) => {
    setCodeLength(response.otpLength || DEFAULT_CODE_LENGTH);
    setResendIn(response.resendAfterSeconds ?? 60);
    setDebugCode(response.debugCode);
  };

  const startProof = async () => {
    setLoading(true);
    try {
      const response = await requestPhoneProof();
      setCodeLength(response.otpLength || DEFAULT_CODE_LENGTH);
      setDebugCode(response.debugCode);
      setResendIn(60);
      setStep('proof');
      setErrors({});
    } catch (error) {
      setErrors((e) => ({ ...e, phone: messageFor(error, 'Could not send a code. Try again.') }));
    } finally {
      setLoading(false);
    }
  };

  const submitProof = async () => {
    if (proofCode.length !== codeLength) return;
    setLoading(true);
    try {
      const { proofToken: token } = await verifyPhoneProof(proofCode);
      setProofToken(token);
      setProofCode('');
      setStep('phone');
      setErrors({});
    } catch (error) {
      setErrors((e) => ({ ...e, code: messageFor(error, 'That code is not right. Try again.') }));
    } finally {
      setLoading(false);
    }
  };

  const submitPhone = async () => {
    const normalized = normalisePhone(phone);
    if (!/^\+?07[0-9]{8}$/.test(normalized)) {
      setErrors((e) => ({ ...e, phone: 'Enter a valid 07… number' }));
      return;
    }
    setLoading(true);
    try {
      const response = await requestMePhone({ phone: normalized, proofToken });
      applyRequest(response);
      setPhone(normalized);
      setStep('code');
      setErrors({});
    } catch (error) {
      setErrors((e) => ({ ...e, phone: messageFor(error, 'Could not send code. Try again.') }));
    } finally {
      setLoading(false);
    }
  };

  const submitCode = async () => {
    const trimmed = code.trim();
    if (trimmed.length !== codeLength) return;
    setLoading(true);
    try {
      const result = await verifyMePhone({ phone, code: trimmed, proofToken });
      updateSessionUser({ phone: result.phone, phoneVerified: true });
      setStep('done');
      await new Promise((r) => setTimeout(r, 600));
      router.replace('/home' as never);
    } catch (error) {
      setErrors((e) => ({ ...e, code: messageFor(error, 'That code is not right. Try again.') }));
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    await endSession();
    router.replace('/welcome' as never);
  };

  const title =
    step === 'proof'
      ? 'Confirm your number'
      : step === 'done'
        ? 'Phone verified'
        : changing
          ? 'Your new number'
          : 'Verify your phone number';

  const body =
    step === 'proof'
      ? `We'll text a code to ${user?.phone ?? 'your number'} to confirm it's you.`
      : step === 'phone'
        ? "We'll send a 4-digit code to verify your phone number."
        : step === 'done'
          ? 'Redirecting…'
          : 'Check your SMS and enter the code below.';

  return (
    <AuthScreen
      blobs={[]}
      loading={loading}
      contentTop={40}
      footer={
        step === 'code' && debugCode && __DEV__ ? (
          <Text style={styles.debugHint}>Debug code: {debugCode}</Text>
        ) : undefined
      }>
      <Text style={styles.hey} maxFontSizeMultiplier={1.3}>
        {title}
      </Text>
      <Text style={styles.lets} maxFontSizeMultiplier={1.3}>
        {body}
      </Text>

      <View style={styles.form}>
        {step === 'proof' && (
          <>
            <CodeInput
              value={proofCode}
              onChangeText={setProofCode}
              codeLength={codeLength}
              error={errors.code}
              onComplete={submitProof}
            />
            <PillButton
              label="Confirm"
              onPress={submitProof}
              disabled={proofCode.length !== codeLength}
              style={styles.primary}
            />
            {debugCode && __DEV__ ? <Text style={styles.debugHint}>Debug code: {debugCode}</Text> : null}
          </>
        )}

        {step === 'phone' && (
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
              onSubmitEditing={submitPhone}
            />
            <PillButton label="Send code" onPress={submitPhone} style={styles.primary} />
            <PillButton
              label="Sign out"
              variant="outline"
              showArrow={false}
              onPress={signOut}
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
              onComplete={submitCode}
            />
            <PillButton
              label="Verify"
              onPress={submitCode}
              disabled={code.length !== codeLength}
              style={styles.primary}
            />
            <PillButton
              label={resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
              variant="outline"
              showArrow={false}
              disabled={resendIn > 0}
              onPress={submitPhone}
              style={styles.skip}
            />
          </>
        )}

        {step === 'done' && (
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
    fontSize: 24,
    lineHeight: 29,
    color: auth.text,
  },
  lets: {
    marginTop: 4,
    fontFamily: font.poppinsSemi,
    fontSize: 17,
    lineHeight: 22,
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
