import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { RequireRole } from '@/components/require-role';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { formatWindow } from '@/lib/format';
import { callRpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { statusChip } from '@/lib/status';
import { colors, radius, shadow, space, text } from '@/theme';

type Technician = {
  user_id: string;
  display_name: string;
  active: boolean;
  verified_at: string | null;
};

type AssignmentRow = {
  technician_id: string;
  crew_role: string;
  status: string;
  bookings: {
    id: string;
    reference: string;
    status: string;
    scheduled_start: string;
    scheduled_end: string;
    customer_name: string | null;
  } | null;
};

async function fetchTeam() {
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const dayEnd = tomorrow.toISOString();

  const [techsRes, assignmentsRes] = await Promise.all([
    supabase
      .from('technician_profiles')
      .select('user_id, display_name, active, verified_at')
      .order('display_name'),
    supabase
      .from('job_assignments')
      .select(
        'technician_id, crew_role, status, bookings!inner(id, reference, status, scheduled_start, scheduled_end, customer_name)',
      )
      .not('status', 'in', '(removed,declined)')
      .neq('bookings.status', 'cancelled')
      .gte('bookings.scheduled_start', dayStart)
      .lt('bookings.scheduled_start', dayEnd),
  ]);
  const failure = techsRes.error ?? assignmentsRes.error;
  if (failure) throw new Error(failure.message);
  return {
    technicians: (techsRes.data ?? []) as unknown as Technician[],
    assignments: (assignmentsRes.data ?? []) as unknown as AssignmentRow[],
  };
}

function TeamContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['team'],
    queryFn: fetchTeam,
  });

  const setRoster = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error: rpcError } = await callRpc('set_technician_active', {
        p_technician: id,
        p_active: active,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['team'] }),
        queryClient.invalidateQueries({ queryKey: ['dispatch'] }),
      ]);
    },
    onError: (mutationError) => Alert.alert('Could not change the roster', mutationError.message),
  });

  const technicians = data?.technicians ?? [];
  const assignments = data?.assignments ?? [];

  return (
    <Screen title="Team" subtitle="Technician status for today">
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load the team.</Text>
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
          {technicians.map((tech) => {
            const jobs = assignments.filter((row) => row.technician_id === tech.user_id);
            return (
              <View key={tech.user_id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={styles.rowText}>
                    <Text style={styles.bodyStrong}>{tech.display_name}</Text>
                    <Text style={styles.caption}>
                      {tech.active ? 'On the roster' : 'Off the roster'}
                      {tech.verified_at ? ' · ID verified' : ''}
                    </Text>
                  </View>
                  <Button
                    label={tech.active ? 'Set off' : 'Set on'}
                    variant="secondary"
                    onPress={() => setRoster.mutate({ id: tech.user_id, active: !tech.active })}
                    loading={setRoster.isPending}
                  />
                </View>
                {jobs.length ? (
                  jobs.map((row) => {
                    const job = row.bookings;
                    if (!job) return null;
                    const chip = statusChip(job.status);
                    return (
                      <View key={`${job.id}-${row.crew_role}`} style={styles.jobRow}>
                        <View style={styles.rowText}>
                          <Text style={styles.body}>
                            {job.reference} · {row.crew_role === 'lead' ? 'Lead' : 'Helper'}
                          </Text>
                          <Text style={styles.caption}>
                            {formatWindow(job.scheduled_start, job.scheduled_end)} ·{' '}
                            {job.customer_name ?? 'Customer'}
                          </Text>
                        </View>
                        <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                          <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
                        </View>
                      </View>
                    );
                  })
                ) : (
                  <Text style={styles.available}>No job today</Text>
                )}
              </View>
            );
          })}
          {!technicians.length ? (
            <View style={styles.empty}>
              <Text style={styles.bodyStrong}>No technicians yet</Text>
              <Text style={styles.caption}>Technician profiles appear here once invited.</Text>
            </View>
          ) : null}
          <Button label="Open schedule" variant="secondary" onPress={() => router.push('/schedule')} />
        </ScrollView>
      )}
    </Screen>
  );
}

export default function TeamScreen() {
  return (
    <RequireRole roles={['manager', 'admin']}>
      <TeamContent />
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
    gap: space[2],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  rowText: { flex: 1, gap: 2 },
  jobRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  body: { ...text.body },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  available: { ...text.caption, color: colors.green700 },
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11 },
  empty: { alignItems: 'center', gap: space[1], padding: space[6] },
});
