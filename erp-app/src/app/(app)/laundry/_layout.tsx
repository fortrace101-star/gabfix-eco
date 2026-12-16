import { Stack } from 'expo-router';

import { RequireRole } from '@/components/require-role';
import { colors } from '@/theme';

export default function LaundryLayout() {
  return (
    <RequireRole roles={['laundry_operator']}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="new" />
        <Stack.Screen name="[id]" />
        <Stack.Screen name="prices" />
        <Stack.Screen name="machines" />
      </Stack>
    </RequireRole>
  );
}
