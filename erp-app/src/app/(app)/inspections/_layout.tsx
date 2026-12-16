import { Stack } from 'expo-router';

import { RequireRole } from '@/components/require-role';
import { colors } from '@/theme';

export default function InspectionsLayout() {
  return (
    <RequireRole roles={['technician', 'manager', 'admin']}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="[id]" />
      </Stack>
    </RequireRole>
  );
}
