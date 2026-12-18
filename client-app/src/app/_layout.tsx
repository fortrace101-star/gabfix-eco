import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from '@expo-google-fonts/poppins';
import { useFonts } from 'expo-font';
import { Stack, router, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppLockGate } from '@/components/auth/app-lock-gate';
import { AppErrorBoundary } from '@/components/ui/error-boundary';
import { ForceUpdateScreen } from '@/components/ui/force-update';
import { OfflineBanner } from '@/components/ui/offline-banner';
import { SessionExpiredModal } from '@/components/ui/session-expired-modal';
import { ToastHost } from '@/components/ui/toast';
import { isUpdateRequired } from '@/config/release';
import { getNotifications } from '@/lib/native-module';
import { migrateLegacyAccountCache } from '@/lib/account-cache';
import { runMockBookingChecks } from '@/lib/assignment';
import { installNotificationBridge, setAppBadgeCount, syncPushToken } from '@/lib/push';
import { cleanupDraftMedia } from '@/lib/media';
import { hydrateAddresses } from '@/store/addresses';
import { getBookingDraft, hydrateBookingDraft } from '@/store/booking';
import { hydrateBookings } from '@/store/bookings';
import { refreshDeviceSessions } from '@/store/device-sessions';
import { hydrateLoginActivity } from '@/store/login-activity';
import { hydrateMediaUploads } from '@/store/media-uploads';
import { hydrateMessages, syncBookingThreads } from '@/store/messages';
import { hydrateNotifications, syncNotifications, useUnreadNotificationCount } from '@/store/notifications';
import { hydratePaymentMethods } from '@/store/payment-methods';
import { hydrateCleanerRequests } from '@/store/cleaner-requests';
import { hydratePlans } from '@/store/plans';
import { hydrateProfileSettings } from '@/store/profile-settings';
import { hydrateQuotes } from '@/store/quotes';
import { hydrateReviews } from '@/store/reviews';
import { hydrateSecurity } from '@/store/security';
import { hydrateServiceUpdates } from '@/store/service-updates';
import { hydrateTickets } from '@/store/tickets';
import { getSessionState, restoreSession, useSession } from '@/store/session';
import { auth } from '@/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });

  const [sessionRestored, setSessionRestored] = useState(false);
  const session = useSession();
  const signedInUserId = session?.user.id ?? null;
  const unreadNotifications = useUnreadNotificationCount();
  const hydratedAccountId = useRef<string | null>(null);
  const pathname = usePathname();
  const phoneVerified = session?.user.phoneVerified;

  // A number that has not been proved by SMS keeps the account on the verify screen.
  // The server enforces the same rule before spending money, so this gate is about
  // not letting the app pretend the account is ready.
  useEffect(() => {
    if (!sessionRestored || !session || phoneVerified !== false) return;
    const allowed = ['/add-phone', '/welcome', '/login', '/sign-up', '/otp', '/forgot-password'];
    if (allowed.includes(pathname) || pathname.startsWith('/policies') || pathname.startsWith('/help')) return;
    router.replace('/add-phone' as never);
  }, [sessionRestored, session, phoneVerified, pathname]);

  const hydrateAccountStores = async () => {
    await Promise.all([
      hydrateBookingDraft().then(() => {
        cleanupDraftMedia(getBookingDraft()?.media?.items.map((item) => item.uri) ?? []);
      }),
      hydrateBookings(),
      hydratePlans(),
      hydrateCleanerRequests(),
      hydrateAddresses(),
      hydrateQuotes(),
      hydrateTickets(),
      hydratePaymentMethods(),
      hydrateMessages(),
      hydrateNotifications(),
      hydrateProfileSettings(),
      hydrateReviews(),
      hydrateSecurity(),
      hydrateServiceUpdates(),
      hydrateLoginActivity(),
      hydrateMediaUploads(),
    ]);
  };

  useEffect(() => {
    // Restore the session first so account-scoped stores hydrate against the
    // correct account identity (or stay empty when signed out).
    (async () => {
      // The session comes first: device sessions and login activity are account-scoped API
      // reads, so they would 401 against a token that has not been restored yet.
      await restoreSession();
      void refreshDeviceSessions();
      const accountId = getSessionState().session?.user.id ?? null;
      hydratedAccountId.current = accountId;
      // A restored session owns the pre-account-scoping cache on this device, so
      // move it into that account's namespace before the stores read it.
      if (accountId) await migrateLegacyAccountCache(accountId);
      await hydrateAccountStores();
    })()
      .catch(() => undefined)
      .finally(() => setSessionRestored(true));
  }, []);

  // Rehydrate account-scoped stores when the signed-in account changes (sign in,
  // switch account, or sign out). Reset happens in the session store; this loads
  // the new account's own cache object.
  useEffect(() => {
    if (!sessionRestored) return;
    if (hydratedAccountId.current === signedInUserId) return;
    hydratedAccountId.current = signedInUserId;
    void hydrateAccountStores();
    // Devices list is account-scoped too: refresh on every sign-in/out change.
    void refreshDeviceSessions(true);
  }, [sessionRestored, signedInUserId]);

  useEffect(() => {
    if ((fontsLoaded || fontError) && sessionRestored) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError, sessionRestored]);

  // Push is addressed by device token, so every signed-in launch registers this handset.
  // A build without the notifications module has nothing to register, and a failed sync
  // must never surface as a startup error.
  useEffect(() => {
    if (!signedInUserId || !getNotifications()) return;
    void syncPushToken().catch(() => undefined);
    // Retry on foreground: a permission granted later in Settings, or a token
    // the server did not yet accept, is synced without a reinstall.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncPushToken().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [signedInUserId]);

  // Push to app: foreground pushes reach the drawer and taps open the screen.
  useEffect(() => {
    if (!signedInUserId || !getNotifications()) return;
    return installNotificationBridge();
  }, [signedInUserId]);

  // Launcher icon badge mirrors the unread items in the notifications drawer;
  // cleared on sign-out. Best effort on Android launchers without icon badges.
  useEffect(() => {
    void setAppBadgeCount(signedInUserId ? unreadNotifications : 0);
  }, [signedInUserId, unreadNotifications]);

  // Keeps the Messages badge current while the app is open, including a chat
  // that opens when a technician is assigned.
  useEffect(() => {
    if (!signedInUserId) return;
    void syncBookingThreads();
    const timer = setInterval(() => void syncBookingThreads(), 15_000);
    return () => clearInterval(timer);
  }, [signedInUserId]);

  // Durable alerts come from the server so the drawer and bell badge are right
  // even when a push arrived while the app was closed. Refresh on sign-in,
  // when the app returns to the foreground, and on a slow poll.
  useEffect(() => {
    if (!signedInUserId) return;
    void syncNotifications();
    const timer = setInterval(() => void syncNotifications(), 30_000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncNotifications();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [signedInUserId]);

  // S1 12.3/12.4: mock assignment and completion. Runs once after hydration, whenever the
  // app comes back to the foreground, and every 30 s while it is open.
  useEffect(() => {
    if (!sessionRestored) return;
    runMockBookingChecks();
    const timer = setInterval(() => runMockBookingChecks(), 30_000);
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') runMockBookingChecks();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [sessionRestored]);

  if ((!fontsLoaded && !fontError) || !sessionRestored) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <SafeAreaProvider>
        <AppErrorBoundary>
          {isUpdateRequired() ? (
            <ForceUpdateScreen />
          ) : (
            <>
              <StatusBar style="dark" />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: auth.bgTop },
                  animation: 'slide_from_right',
                }}>
                <Stack.Screen name="index" options={{ animation: 'fade' }} />
                <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
                <Stack.Screen name="welcome-back" options={{ animation: 'fade' }} />
                <Stack.Screen name="login" />
                <Stack.Screen name="sign-up" />
                <Stack.Screen name="otp" />
                <Stack.Screen name="forgot-password" />
                <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
                <Stack.Screen
                  name="book/[slug]/details"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'slide_from_right',
                  }}
                />
                <Stack.Screen
                  name="book/[slug]/add-ons"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'slide_from_right',
                  }}
                />
                <Stack.Screen
                  name="book/[slug]/scope"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'slide_from_right',
                  }}
                />
                <Stack.Screen
                  name="book/[slug]/schedule"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'slide_from_right',
                  }}
                />
                <Stack.Screen
                  name="book/[slug]/location"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'slide_from_right',
                  }}
                />
                <Stack.Screen
                  name="book/[slug]/review"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'slide_from_right',
                  }}
                />
                <Stack.Screen
                  name="payment/[id]"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'slide_from_right',
                    gestureEnabled: false,
                  }}
                />
                <Stack.Screen
                  name="book/[slug]/confirmed"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'fade',
                    gestureEnabled: false,
                  }}
                />
                <Stack.Screen name="booking/plans" />
                <Stack.Screen name="booking/[id]" />
                <Stack.Screen name="booking/[id]/track" />
                <Stack.Screen name="booking/[id]/receipt" />
                <Stack.Screen name="cleaner/[id]" />
                <Stack.Screen name="policies/[doc]" />
                <Stack.Screen name="quote/[slug]" />
                <Stack.Screen name="quote-details" />
                <Stack.Screen name="refer" />
                <Stack.Screen name="refer/[stage]" />
                <Stack.Screen name="addresses/index" />
                <Stack.Screen name="addresses/[id]" />
                <Stack.Screen name="help/index" />
                <Stack.Screen name="help/faq" />
                <Stack.Screen name="help/contact" />
                <Stack.Screen name="dev/index" />
                <Stack.Screen name="help/tickets" />
                <Stack.Screen name="help/tickets/[id]" />
                <Stack.Screen name="chat/[threadId]" />
                <Stack.Screen name="notifications" />
                <Stack.Screen name="booking/[id]/rate" />
                <Stack.Screen name="profile/edit" />
                <Stack.Screen name="profile/notification-preferences" />
                <Stack.Screen name="profile/security/index" />
                <Stack.Screen name="profile/security/password" />
                <Stack.Screen name="profile/security/two-factor" />
                <Stack.Screen name="profile/security/activity" />
                <Stack.Screen name="profile/devices" />
                <Stack.Screen name="profile/promos" />
                <Stack.Screen name="search" />
                <Stack.Screen name="service/[slug]/reviews" />
                <Stack.Screen name="service/[slug]" />
                <Stack.Screen name="profile/payments" />
                <Stack.Screen name="support-panel" />
              </Stack>
              <OfflineBanner />
              <SessionExpiredModal />
              <ToastHost />
              <AppLockGate />
            </>
          )}
        </AppErrorBoundary>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
