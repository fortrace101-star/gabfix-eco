import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

export default function SignInScreen() {
  const { beginSignIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!email.trim() || !password) {
      setError('Enter your work email and password.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await beginSignIn(email.trim(), password);
      router.push('/verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Try again.');
    } finally {
      setSubmitting(false);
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
            <Text style={styles.brandTitle}>Gabfix Portal</Text>
            <Text style={styles.brandSubtitle}>Staff operations · Uganda</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sign in</Text>
            <Text style={styles.cardHint}>Use the work account your manager invited.</Text>

            <TextField
              label="Work email"
              value={email}
              onChangeText={setEmail}
              placeholder="name@gabfix.ug"
              keyboardType="email-address"
              autoComplete="email"
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              secureTextEntry={!showPassword}
              autoComplete="password"
              trailing={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  hitSlop={8}
                  onPress={() => setShowPassword((current) => !current)}>
                  <Text style={styles.eye}>{showPassword ? 'Hide' : 'Show'}</Text>
                </Pressable>
              }
            />

            {error ? (
              <View style={styles.errorBox} accessibilityRole="alert">
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Button label="Continue" onPress={submit} loading={submitting} />

            <View style={styles.footerRow}>
              <Pressable
                accessibilityRole="link"
                hitSlop={12}
                style={styles.footerCenter}
                onPress={() => router.push('/sign-up')}>
                <Text style={styles.footerLink}>Create Account</Text>
              </Pressable>
              <Pressable
                accessibilityRole="link"
                hitSlop={12}
                style={styles.footerRight}
                onPress={() => router.push('/recover')}>
                <Text style={styles.footerLink}>Forgot Password</Text>
              </Pressable>
            </View>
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
  // One row: "Create Account" sits centred on the button's axis, "Forgot Password"
  // hangs off the right edge. Absolute positioning keeps the centre exact whatever
  // width the right label takes.
  footerRow: { paddingTop: space[1], minHeight: 18, justifyContent: 'center' },
  // The layout lives on the pressable (so the target is the whole label); the shared
  // `footerLink` carries the type and colour that both labels share.
  footerCenter: {
    // Sits two text lines below the row's first line.
    marginTop: 36,
    alignSelf: 'center',
  },
  footerRight: { position: 'absolute', right: 0, top: 0 },
  footerLink: {
    ...text.caption,
    // 10% up from the 12px caption size.
    fontSize: 13.2,
    lineHeight: 18,
    color: colors.green500,
    textDecorationLine: 'underline',
  },
  eye: { ...text.caption, color: colors.textMuted },
});
