import { useQuery } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { JobCard } from '@/components/job-card';
import { WeekCalendar } from '@/components/jobs/week-calendar';
import { OfflineBanner } from '@/components/offline-banner';
import { Screen } from '@/components/ui/screen';
import { ACTIVE_STATUSES } from '@/lib/status';
import { supabase } from '@/lib/supabase';
import { markTabSeen } from '@/store/badges';
import { useAuth } from '@/store/auth';
import { colors, radius, space, text } from '@/theme';

type JobRow = {
  id: string;
  reference: string;
  status: string;
  scheduled_start: string;
  scheduled_end: string;
  created_at: string;
  total_price: number | null;
  customer_name: string | null;
  addresses: { line1: string; area: string | null } | null;
  booking_items: {
    quantity: number;
    option_name: string | null;
    services: { name: string } | null;
  }[];
  job_assignments: { crew_role: string; status: string }[];
};

type Segment = 'list' | 'calendar';

const SEGMENT_LABELS: Record<Segment, string> = {
  list: 'List',
  calendar: 'Calendar',
};

async function fetchJobs(): Promise<JobRow[]> {
  const { data, error } = await supabase
    .from('bookings')
    .select(
      'id, reference, status, scheduled_start, scheduled_end, created_at, total_price, customer_name, addresses(line1, area), booking_items(quantity, option_name, services(name)), job_assignments(crew_role, status)',
    )
    .in('status', ACTIVE_STATUSES)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as JobRow[];
}

export default function JobsScreen() {
  const router = useRouter();
  const { role } = useAuth();
  const isCompany = role === 'admin' || role === 'manager';
  const [segment, setSegment] = useState<Segment>('list');
  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['jobs', 'active'],
    queryFn: fetchJobs,
  });
  // Tick so a New beacon clears after 30 minutes and an Overdue beacon appears on time.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useFocusEffect(
    useCallback(() => {
      markTabSeen('jobs');
    }, []),
  );

  const jobs = data ?? [];

  return (
    <Screen title="Jobs" subtitle={isCompany ? 'All company jobs' : 'Assigned and upcoming work'}>
      <View style={styles.segment}>
        {(['list', 'calendar'] as Segment[]).map((key) => {
          const active = segment === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={
                key === 'calendar' ? 'Calendar, confirmed bookings by day' : `List, ${jobs.length} jobs`
              }
              onPress={() => setSegment(key)}
              style={[styles.segmentItem, active && styles.segmentItemOn]}>
              <Text style={[styles.segmentText, active && styles.segmentTextOn]}>
                {key === 'list' ? `${SEGMENT_LABELS[key]} · ${jobs.length}` : SEGMENT_LABELS[key]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <OfflineBanner />

      {segment === 'calendar' ? (
        <WeekCalendar />
      ) : isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Could not load jobs</Text>
          <Text style={styles.errorBody}>{error.message}</Text>
          <Pressable accessibilityRole="button" onPress={() => void refetch()} style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={jobs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => void refetch()}
              tintColor={colors.green500}
            />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.emptyTitle}>No jobs assigned</Text>
              <Text style={styles.emptyBody}>
                {isCompany
                  ? 'Jobs appear here as customers book. Pull down to refresh.'
                  : 'When dispatch assigns you work it will appear here. Pull down to refresh.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <JobCard job={item} now={now} onPress={() => router.push(`/jobs/${item.id}`)} />
          )}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  segment: {
    flexDirection: 'row',
    gap: space[1],
    marginHorizontal: space[4],
    marginBottom: space[3],
    padding: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segmentItem: {
    flex: 1,
    minHeight: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemOn: { backgroundColor: colors.yellow500 },
  segmentText: { ...text.caption, fontFamily: text.bodyM.fontFamily },
  segmentTextOn: { color: colors.green900, fontFamily: text.bodyM.fontFamily },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  list: { padding: space[4], paddingTop: 0, gap: space[3], paddingBottom: space[8] },
  errorTitle: { ...text.h3 },
  errorBody: { ...text.caption, textAlign: 'center' },
  retry: { paddingHorizontal: space[4], paddingVertical: space[2] },
  retryText: { ...text.bodyM, color: colors.green500 },
  emptyTitle: { ...text.h3 },
  emptyBody: { ...text.caption, textAlign: 'center', maxWidth: 280 },
});
