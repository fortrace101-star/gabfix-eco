import { Redirect } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

export default function VerifyScreen() {
  // Every hook runs before the early return below, so the screen keeps the same
  // hook order whether or not a challenge is pending.
  const { challenge, verifyOtp, resendOtp, cancelChallenge } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [seconds, setSeconds] = useState(challenge?.resendAfterSeconds ?? 60);
  const length = challenge?.otpLength ?? 6;
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (seconds <= 0) return;
    tick.current = setInterval(() => setSeconds((current) => (current <= 1 ? 0 : current - 1)), 1000);
    return () => {
      if (tick.current) clearInterval(tick.current);
    };
  }, [seconds]);

  if (!challenge) return <Redirect href="/sign-in" />;

  const submit = async () => {
    if (code.length !== length) {
      setError(`Enter the ${length}-digit code from the SMS.`);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await verifyOtp(code);
      // A successful verify installs the session; the root navigator swaps the
      // auth stack out for the app, so there is nothing to navigate to here.
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code did not work. Try again.');
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setError(null);
    setResending(true);
    try {
      await resendOtp();
      setSeconds(challenge.resendAfterSeconds || 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend the code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <BrandLogo size={56} />
            <Text style={styles.brandTitle}>Check your phone</Text>
            <Text style={styles.brandSubtitle}>One more step to finish signing in</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Enter your code</Text>
            <Text style={styles.cardHint}>
              We sent a {length}-digit code to {challenge.phoneMasked}.
            </Text>

            <TextField
              label="Code"
              value={code}
              onChangeText={(next) => setCode(next.replace(/[^0-9]/g, '').slice(0, length))}
              placeholder={'0'.repeat(length)}
              keyboardType="number-pad"
              maxLength={length}
              autoComplete="off"
            />

            {error ? (
              <View style={styles.errorBox} accessibilityRole="alert">
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Button label="Verify" onPress={submit} loading={submitting} />

            <Button
              label={seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}
              variant="secondary"
              onPress={resend}
              loading={resending}
              disabled={seconds > 0}
            />

            {__DEV__ && challenge.debugCode ? (
              <View style={styles.devBox}>
                <Text style={styles.devText}>Local mode — your code is {challenge.debugCode}</Text>
              </View>
            ) : null}

            <Button
              label="Start over"
              variant="ghost"
              onPress={cancelChallenge}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.green700 },
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: space[5], gap: space[6] },
  brand: { alignItems: 'center', gap: space[2] },
  brandTitle: { ...text.h1, color: colors.surface },
  brandSubtitle: { ...text.caption, color: colors.whiteTextMuted },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[5],
    gap: space[4],
    ...shadow.card,
  },
  cardTitle: { ...text.h2 },
  cardHint: { ...text.caption, marginTop: -space[3] },
  errorBox: { backgroundColor: colors.errorBg, borderRadius: radius.input, padding: space[3] },
  errorText: { ...text.caption, color: colors.error },
  devBox: { backgroundColor: colors.warningBg, borderRadius: radius.input, padding: space[3] },
  devText: { ...text.caption, color: colors.textMuted },
});
