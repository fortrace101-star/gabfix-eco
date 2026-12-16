import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { RequireRole } from '@/components/require-role';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { formatDay, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

type FeedRow = {
  id: string;
  title: string;
  body: string | null;
  created_at: string;
  read_at: string | null;
};

async function fetchActivity(profileId: string) {
  const { data, error } = await supabase
    .from('notifications')
    .select('id, title, body, created_at, read_at')
    .eq('user_id', profileId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []) as FeedRow[];
}

function ActivityContent() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { data = [], error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['activity', profile?.id],
    queryFn: () => fetchActivity(profile!.id),
    enabled: !!profile,
  });

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      const { error: updateError } = await supabase
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('id', id)
        .is('read_at', null);
      if (updateError) throw new Error(updateError.message);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['activity'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]);
    },
  });

  return (
    <Screen title="Activity" subtitle="New bookings and exceptions, newest first">
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load activity.</Text>
          <Text style={styles.caption}>{error.message}</Text>
          <Button label="Try again" variant="secondary" onPress={() => void refetch()} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => void refetch()}
              tintColor={colors.green500}
              colors={[colors.green500]}
            />
          }>
          {data.length ? (
            data.map((row) => {
              const unread = !row.read_at;
              return (
                <Pressable
                  key={row.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${row.title}${unread ? ', unread' : ''}`}
                  onPress={() => {
                    if (unread) markRead.mutate(row.id);
                  }}
                  style={({ pressed }) => [
                    styles.card,
                    unread && styles.unreadCard,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.topRow}>
                    <Text style={styles.when}>
                      {formatDay(row.created_at)} · {formatTime(row.created_at)}
                    </Text>
                    {unread ? <View style={styles.dot} /> : null}
                  </View>
                  <Text style={styles.title}>{row.title}</Text>
                  {row.body ? <Text style={styles.caption}>{row.body}</Text> : null}
                </Pressable>
              );
            })
          ) : (
            <View style={styles.empty}>
              <Text style={styles.title}>No activity yet</Text>
              <Text style={styles.caption}>
                New bookings and exceptions will appear here. Pull down to refresh.
              </Text>
            </View>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

export default function ActivityScreen() {
  return (
    <RequireRole roles={['admin']}>
      <ActivityContent />
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  content: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[1],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  unreadCard: { borderColor: colors.green500 },
  pressed: { opacity: 0.85 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  when: { ...text.caption, color: colors.green700 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.green500 },
  title: { ...text.bodyM },
  caption: { ...text.caption },
  empty: { alignItems: 'center', gap: space[1], padding: space[6] },
});
