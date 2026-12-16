import { Stack } from 'expo-router';

import { RequireRole } from '@/components/require-role';
import { colors } from '@/theme';

export default function ChatLayout() {
  return (
    <RequireRole roles={['technician', 'manager', 'admin', 'customer_relations', 'sales_operator']}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="[bookingId]" />
      </Stack>
    </RequireRole>
  );
}
