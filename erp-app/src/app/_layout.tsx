import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from '@expo-google-fonts/poppins';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SyncManager } from '@/components/sync-manager';
// Registers the background location task at module load; the job screen starts it.
import '@/lib/location-sharing';
import { LiveProvider } from '@/lib/live';
import { NotificationsProvider } from '@/lib/notifications';
import { installNotificationTapHandler, syncPushToken } from '@/lib/push';
import { persistQueryCache, restoreQueryCache } from '@/lib/query-persistence';
import { AuthProvider, useAuth } from '@/store/auth';
import { hydrateBadges } from '@/store/badges';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 },
  },
});

function RootNavigator() {
  const { status, profile } = useAuth();

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync();
  }, [status]);

  // Job and chat pushes reach this handset even when the app is closed. Retrying
  // on foreground picks up a permission the technician granted in Settings
  // after signing in, which would otherwise leave the phone unregistered.
  useEffect(() => {
    if (status !== 'signedIn' || !profile?.id) return;
    void syncPushToken(profile.id);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncPushToken(profile.id);
    });
    return () => subscription.remove();
  }, [status, profile?.id]);

  // Restore the last snapshot for this account, then keep it updated while
  // signed in. Sign-out clears both the memory and persisted copies.
  useEffect(() => {
    if (status !== 'signedIn' || !profile?.id) return;
    void restoreQueryCache(queryClient, profile.id);
    return persistQueryCache(queryClient, profile.id);
  }, [status, profile?.id]);

  // Tapping an assignment push opens that job, including on a cold start.
  useEffect(() => {
    if (status !== 'signedIn') return;
    return installNotificationTapHandler();
  }, [status]);

  if (status === 'loading') return null;

  return (
    <LiveProvider>
      <NotificationsProvider>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
          <Stack.Screen name="index" />
          <Stack.Protected guard={status === 'signedIn'}>
            <Stack.Screen name="(app)" />
          </Stack.Protected>
          <Stack.Protected guard={status === 'signedOut'}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
        </Stack>
      </NotificationsProvider>
    </LiveProvider>
  );
}

export default function RootLayout() {
  useEffect(() => {
    void hydrateBadges();
  }, []);

  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });

  // A font failure must not leave the splash up forever; fall back to system fonts.
  if (!fontsLoaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <StatusBar style="dark" />
            <SyncManager />
            <RootNavigator />
          </AuthProvider>
        </QueryClientProvider>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
