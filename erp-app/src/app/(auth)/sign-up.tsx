import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

export default function SignUpScreen() {
  const { beginSignUp } = useAuth();
  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!code.trim()) return setError('Enter the access code from your owner.');
    if (fullName.trim().length < 2) return setError('Enter your full name.');
    if (!email.trim()) return setError('Enter your work email.');
    if (!phone.trim()) return setError('Enter your phone number.');
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      return setError('Use a password with at least 8 characters, a letter and a digit.');
    }

    setError(null);
    setSubmitting(true);
    try {
      await beginSignUp({
        code: code.trim(),
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      });
      router.push('/verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start. Check the code and try again.');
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
            <Text style={styles.brandTitle}>Create your account</Text>
            <Text style={styles.brandSubtitle}>Staff operations · Uganda</Text>
          </View>

          <View style={styles.card}>
            <TextField
              label="Access code"
              value={code}
              onChangeText={setCode}
              placeholder="XXXX-XXXX-XXXX"
              autoCapitalize="characters"
            />
            <TextField label="Full name" value={fullName} onChangeText={setFullName} placeholder="Your name" />
            <TextField
              label="Work email"
              value={email}
              onChangeText={setEmail}
              placeholder="name@gabfix.ug"
              keyboardType="email-address"
              autoComplete="email"
            />
            <TextField
              label="Phone"
              value={phone}
              onChangeText={setPhone}
              placeholder="07XX XXX XXX"
              keyboardType="phone-pad"
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="At least 8 characters"
              secureTextEntry
              autoComplete="password"
            />

            {error ? (
              <View style={styles.errorBox} accessibilityRole="alert">
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Button label="Continue" onPress={submit} loading={submitting} />
            <Button label="Back to sign in" variant="ghost" onPress={() => router.back()} />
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
  errorBox: { backgroundColor: colors.errorBg, borderRadius: radius.input, padding: space[3] },
  errorText: { ...text.caption, color: colors.error },
});
