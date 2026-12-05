import { useIdTokenAuthRequest } from 'expo-auth-session/providers/google';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform } from 'react-native';

import { loginWithGoogle } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';
import { googleClientIds, hasGoogleSignIn } from '@/lib/config';
import { startSession } from '@/store/session';

/**
 * Google sign-in shared by the Log in and Sign up screens.
 *
 * The app opens Google in the system browser (or a popup on web) with
 * `expo-auth-session`, takes the ID token and posts it to `POST /auth/google`,
 * which creates the Supabase session on the server. A first-time Google user is
 * turned into a customer profile by the auth trigger, so the same button signs
 * up and signs in.
 */
/**
 * `useIdTokenAuthRequest` throws when the current platform's client ID is
 * missing, which would blank the Login and Sign up screens in a build that has
 * not been given Google credentials yet. A placeholder keeps the hook mounted;
 * `signIn` refuses to prompt while `hasGoogleSignIn` is false.
 */
const UNCONFIGURED_CLIENT_ID = '000000000000-unconfigured.apps.googleusercontent.com';

/** React Native Web does not surface `Alert`, so the browser uses `window.alert`. */
const showMessage = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
};

export function useGoogleSignIn() {
  const [request, , promptAsync] = useIdTokenAuthRequest({
    webClientId: googleClientIds.webClientId ?? UNCONFIGURED_CLIENT_ID,
    iosClientId: googleClientIds.iosClientId ?? UNCONFIGURED_CLIENT_ID,
    androidClientId: googleClientIds.androidClientId ?? UNCONFIGURED_CLIENT_ID,
  });
  const [loading, setLoading] = useState(false);

  const signIn = async (): Promise<void> => {
    if (loading) return;
    if (!hasGoogleSignIn) {
      showMessage(
        'Google sign-in',
        'Google sign-in is not configured in this build yet. Add the Google client IDs to the app environment.',
      );
      return;
    }

    setLoading(true);
    try {
      const result = await promptAsync();
      if (result.type !== 'success') return;

      const idToken = result.params?.id_token;
      if (!idToken) {
        showMessage('Google sign-in', 'Google did not return a sign-in token. Try again.');
        return;
      }

      const session = await loginWithGoogle(idToken);
      await startSession(session, { remember: true });
      router.replace('/welcome-back');
    } catch (error) {
      const message =
        error instanceof ApiError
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
    ready: Boolean(request),
  };
}
