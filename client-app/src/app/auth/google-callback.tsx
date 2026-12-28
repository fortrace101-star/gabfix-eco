import { useEffect } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';

import { finishGoogleSignIn } from '@/lib/google-auth';
import { colors } from '@/theme';
import * as SecureStore from 'expo-secure-store';

const PENDING_KEY = 'gabfix.google.pending';

export default function GoogleCallbackScreen() {
  const params = useLocalSearchParams();

  useEffect(() => {
    let mounted = true;

    const complete = async () => {
      // Only try to complete if a pending verifier still exists
      // (the browser promise may have already finished the sign-in).
      const raw = await SecureStore.getItemAsync(PENDING_KEY);
      if (!raw) {
        // Browser already completed — just route forward
        if (mounted) router.replace('/home' as any);
        return;
      }

      try {
        const url = (params.__url as string) ?? Linking.createURL('/auth/google-callback');
        const result = await finishGoogleSignIn(url);
        if (mounted) {
          if (result.status === 'signed-in') {
            router.replace((result.needsPhone ? '/add-phone' : '/home') as any);
          } else {
            router.replace('/login' as any);
          }
        }
      } catch {
        if (mounted) router.replace('/login');
      }
    };

    complete();
    return () => {
      mounted = false;
    };
  }, [params.__url]);

  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface }}>
      <ActivityIndicator size="large" />
      <Text style={{ marginTop: 16, color: colors.textMuted }}>Signing in with Google…</Text>
    </View>
  );
}
