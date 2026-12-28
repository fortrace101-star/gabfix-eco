import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { BrandTabBar } from '@/components/navigation/brand-tab-bar';
import { Button } from '@/components/ui/button';
import { HIDDEN_TAB_ROUTES, navFor, type TabKey } from '@/lib/nav';
import { useAuth } from '@/store/auth';
import { colors, font, size } from '@/theme';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

// Expo Router reads this for the tab navigator's first screen. Home is where a
// technician starts the day.
export const unstable_settings = { anchor: 'home' };

/** Routes inside the tab stack, whether or not this role has a tab for them. */
const TAB_ROUTES: TabKey[] = [
  'home',
  'jobs',
  'schedule',
  'cash',
  'chat',
  'laundry',
  'profile',
  'money',
  'staff',
  'activity',
  'dispatch',
  'approvals',
  'team',
  'leads',
  'follow-ups',
  'customers',
  'commission',
  'machines',
  'prices',
];

export default function AppLayout() {
  const { status, role, profile, capabilities, signOut } = useAuth();

  // Signed out (for example after the session ends) goes straight to sign-in.
  if (status === 'signedOut') return <Redirect href="/sign-in" />;

  // Signed in but the staff profile is missing or could not be read. Show why
  // instead of rendering tabs with no role, which looked like a blank screen.
  if (!profile) {
    return (
      <View style={styles.deactivated}>
        {status === 'loading' ? (
          <ActivityIndicator color={colors.green500} />
        ) : (
          <>
            <Text style={styles.deactivatedTitle}>Account not ready</Text>
            <Text style={styles.deactivatedBody}>
              We could not load your staff profile. Check your connection and try again, or sign
              out and sign in again.
            </Text>
          </>
        )}
        <Button label="Sign out" variant="secondary" onPress={() => void signOut()} />
      </View>
    );
  }

  if (profile.status === 'deactivated') {
    return (
      <View style={styles.deactivated}>
        <Text style={styles.deactivatedTitle}>Account deactivated</Text>
        <Text style={styles.deactivatedBody}>
          Your access to the Gabfix portal has been turned off. Contact your manager if this is a
          mistake.
        </Text>
        <Button label="Sign out" variant="secondary" onPress={() => void signOut()} />
      </View>
    );
  }

  // Tabs come from ROLE_NAV: role order first, then the rest hidden (href: null)
  // so deep links still resolve and a wrong role lands on Home.
  const nav = navFor(role, capabilities);
  const items = new Map(nav.map((item) => [item.key, item]));
  const ordered: TabKey[] = [
    ...nav.map((item) => item.key),
    ...TAB_ROUTES.filter((key) => !items.has(key)),
  ];
  const hiddenRoutes = new Set<string>([
    ...TAB_ROUTES.filter((key) => !items.has(key)),
    ...HIDDEN_TAB_ROUTES,
  ]);

  return (
    <Tabs
      backBehavior="initialRoute"
      tabBar={(props) => <BrandTabBar {...props} hiddenRoutes={hiddenRoutes} />}
      screenOptions={{
        headerShown: false,
        tabBarStyle: { minHeight: size.tabBar },
        sceneStyle: { backgroundColor: colors.bg },
      }}>
      {ordered.map((key) => {
        const item = items.get(key);
        return (
          <Tabs.Screen
            key={key}
            name={key}
            options={{
              title: item?.title ?? key.charAt(0).toUpperCase() + key.slice(1),
              href: item ? undefined : null,
            }}
          />
        );
      })}
      {/* Routes inside the tabs so the bar stays visible, filtered out of the bar itself. */}
      {HIDDEN_TAB_ROUTES.filter((name) => name !== 'index').map((name) => (
        <Tabs.Screen key={name} name={name} options={{ href: null }} />
      ))}
      <Tabs.Screen name="index" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  deactivated: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    gap: 12,
    backgroundColor: colors.bg,
  },
  deactivatedTitle: { fontFamily: font.heading, fontSize: 24, color: colors.text },
  deactivatedBody: { fontFamily: font.body, fontSize: 15, lineHeight: 22, color: colors.textMuted },
});
