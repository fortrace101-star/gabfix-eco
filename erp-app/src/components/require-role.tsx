import { Redirect } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import type { Role } from '@/lib/capabilities';
import { useAuth } from '@/store/auth';
import { colors } from '@/theme';

/**
 * Route guard for a role-restricted screen group (Notifs & State §9.4).
 * A role that is not listed is sent back to its own Home. The database policy
 * is still the real gate; this only stops a wrong screen from opening.
 */
export function RequireRole({ roles, children }: { roles: readonly Role[]; children: ReactNode }) {
  const { status, role, profile } = useAuth();
  if (status === 'loading' || (status === 'signedIn' && !profile)) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.green500} />
      </View>
    );
  }
  if (!role || !roles.includes(role)) {
    return <Redirect href="/home" />;
  }
  return <>{children}</>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
