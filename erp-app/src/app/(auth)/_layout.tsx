import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/store/auth';
import { colors } from '@/theme';

export default function AuthLayout() {
  const { status } = useAuth();

  // Once the session is installed, leave the auth screens explicitly. Relying on
  // a route guard to swap the stack can leave the app on a blocked route (blank).
  if (status === 'signedIn') return <Redirect href="/home" />;

  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
