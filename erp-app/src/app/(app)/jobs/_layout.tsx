import { Stack } from 'expo-router';

import { RequireRole } from '@/components/require-role';
import { colors } from '@/theme';

export default function JobsLayout() {
  return (
    <RequireRole roles={['technician', 'manager', 'admin', 'customer_relations']}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="[id]" />
      </Stack>
    </RequireRole>
  );
}
