import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform } from 'react-native';

import { signInWithGoogle, type GoogleResult } from '@/lib/google-auth';

/** React Native Web does not surface `Alert`, so the browser uses `window.alert`. */
const showMessage = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
};

export function useGoogleSignIn() {
  const [loading, setLoading] = useState(false);

  const signIn = async (): Promise<void> => {
    if (loading) return;

    setLoading(true);
    try {
      const result: GoogleResult = await signInWithGoogle();
      if (result.status === 'signed-in') {
        router.replace((result.needsPhone ? '/add-phone' : '/welcome-back') as any);
      }
      // 'cancelled' means the user closed the browser or denied consent — nothing to do.
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Could not sign in with Google. Check your connection and try again.';
      showMessage('Google sign-in', message);
    } finally {
      setLoading(false);
    }
  };

  return {
    signIn,
    loading,
  };
}
