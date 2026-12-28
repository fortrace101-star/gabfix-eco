import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { isNewBooking, isOverdueUnassigned } from '@/lib/booking-beacons';
import { formatDay, formatWindow } from '@/lib/format';
import { callRpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { statusChip, ACTIVE_STATUSES } from '@/lib/status';
import { colors, radius, shadow, space, text } from '@/theme';

type BookingRow = {
  id: string;
  reference: string;
  status: string;
  scheduled_start: string;
  scheduled_end: string;
  created_at: string;
  customer_name: string | null;
  addresses: { line1: string; area: string | null } | null;
  booking_items: {
    quantity: number | null;
    option_name: string | null;
    services: { name: string } | null;
  }[];
  job_assignments: { technician_id: string; crew_role: string; status: string }[];
};

type EligibleRow = {
  technician_id: string;
  display_name: string;
  qualified: boolean;
  active: boolean;
  busy_with: string | null;
  eligible: boolean;
  reason: string | null;
};

type TechLoad = { count: number; hours: number };

async function fetchDispatch() {
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dayEnd = tomorrow.toISOString();

  const [bookingsRes, techsRes, skillsRes, loadRes] = await Promise.all([
    supabase
      .from('bookings')
      .select(
        'id, reference, status, scheduled_start, scheduled_end, created_at, customer_name, addresses(line1, area), booking_items(quantity, option_name, services(name)), job_assignments(technician_id, crew_role, status)',
      )
      .in('status', ['requested', 'awaiting_confirmation', 'confirmed', 'scheduled'])
      .order('scheduled_start', { ascending: true })
      .limit(100),
    supabase.from('technician_profiles').select('user_id, display_name'),
    supabase.from('technician_skills').select('technician_id, skills(name)'),
    supabase
      .from('bookings')
      .select(
        'id, scheduled_start, scheduled_end, status, job_assignments(technician_id, status, starts_at, ends_at)',
      )
      .gte('scheduled_start', dayStart)
      .lt('scheduled_start', dayEnd)
      .in('status', [...ACTIVE_STATUSES, 'completed']),
  ]);
  const failure = bookingsRes.error ?? techsRes.error ?? skillsRes.error ?? loadRes.error;
  if (failure) throw new Error(failure.message);
  const names = new Map(
    ((techsRes.data ?? []) as { user_id: string; display_name: string }[]).map((row) => [
      row.user_id,
      row.display_name,
    ]),
  );
  const skills = new Map<string, string[]>();
  for (const row of (skillsRes.data ?? []) as unknown as {
    technician_id: string;
    skills: { name: string } | null;
  }[]) {
    if (!row.skills?.name) continue;
    const list = skills.get(row.technician_id) ?? [];
    list.push(row.skills.name);
    skills.set(row.technician_id, list);
  }
  const load = new Map<string, TechLoad>();
  for (const booking of (loadRes.data ?? []) as unknown as {
    scheduled_start: string;
    scheduled_end: string;
    job_assignments: { technician_id: string; status: string; starts_at: string | null; ends_at: string | null }[];
  }[]) {
    for (const row of booking.job_assignments ?? []) {
      if (row.status === 'removed' || row.status === 'declined') continue;
      const start = new Date(row.starts_at ?? booking.scheduled_start).getTime();
      const end = new Date(row.ends_at ?? booking.scheduled_end).getTime();
      const current = load.get(row.technician_id) ?? { count: 0, hours: 0 };
      current.count += 1;
      if (end > start) current.hours += (end - start) / 3_600_000;
      load.set(row.technician_id, current);
    }
  }
  return {
    bookings: (bookingsRes.data ?? []) as unknown as BookingRow[],
    names,
    skills,
    load,
  };
}

function formatLoad(value: TechLoad | undefined) {
  if (!value) return 'No jobs today';
  const duration =
    value.hours >= 1
      ? `${value.hours.toFixed(1).replace(/\.0$/, '')} h`
      : `${Math.round(value.hours * 60)} min`;
  return `${value.count} job${value.count === 1 ? '' : 's'} today · ${duration}`;
}

function DispatchContent() {
  const queryClient = useQueryClient();
  const { booking: bookingParam } = useLocalSearchParams<{ booking?: string }>();
  const [selectedId, setSelectedId] = useState<string | null>(bookingParam ?? null);
  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['dispatch'],
    queryFn: fetchDispatch,
  });
  // Tick so a New beacon clears after 30 minutes and an Overdue beacon appears on time.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const eligibleQuery = useQuery({
    queryKey: ['dispatch', 'eligible', selectedId],
    enabled: !!selectedId,
    queryFn: async () => {
      const { data: rows, error: rpcError } = await callRpc<EligibleRow[]>('eligible_technicians', {
        p_booking: selectedId!,
        p_strict: false,
      });
      if (rpcError) throw new Error(rpcError.message);
      return (rows ?? []) as unknown as EligibleRow[];
    },
  });

  const assign = useMutation({
    mutationFn: async ({
      bookingId,
      technicianId,
      crewRole,
    }: {
      bookingId: string;
      technicianId: string;
      crewRole: 'lead' | 'helper';
    }) => {
      const { error: rpcError } = await supabase.rpc('assign_technician', {
        p_booking: bookingId,
        p_technician: technicianId,
        p_crew_role: crewRole,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dispatch'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
        queryClient.invalidateQueries({ queryKey: ['jobs'] }),
      ]);
    },
    onError: (mutationError) => Alert.alert('Could not assign the technician', mutationError.message),
  });

  const bookings = data?.bookings ?? [];
  const names = data?.names ?? new Map<string, string>();
  const skills = data?.skills ?? new Map<string, string[]>();
  const load = data?.load ?? new Map<string, TechLoad>();

  return (
    <Screen title="Dispatch" subtitle="Unassigned and upcoming bookings">
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load dispatch.</Text>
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
          {bookings.map((booking) => {
            const chip = statusChip(booking.status);
            const crew = booking.job_assignments.filter(
              (row) => row.status !== 'removed' && row.status !== 'declined',
            );
            const serviceNames = booking.booking_items
              .map((line) => {
                const name = line.option_name ?? line.services?.name;
                if (!name) return null;
                return (line.quantity ?? 1) > 1 ? `${name} × ${line.quantity}` : name;
              })
              .filter(Boolean)
              .join(', ');
            const open = selectedId === booking.id;
            const isNew = isNewBooking(booking.created_at, now);
            const overdue = isOverdueUnassigned(booking, now);
            return (
              <View key={booking.id} style={styles.card}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => setSelectedId(open ? null : booking.id)}
                  style={styles.cardHead}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.reference}>{booking.reference}</Text>
                    <View style={styles.headRight}>
                      {isNew ? (
                        <View style={styles.newBeacon}>
                          <View style={styles.newDot} />
                          <Text style={styles.newText}>New</Text>
                        </View>
                      ) : null}
                      {overdue ? (
                        <View style={styles.overdueBeacon}>
                          <View style={styles.overdueDot} />
                          <Text style={styles.overdueText}>Overdue</Text>
                        </View>
                      ) : null}
                      <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                        <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
                      </View>
                    </View>
                  </View>
                  <Text style={styles.when}>
                    {formatDay(booking.scheduled_start)} ·{' '}
                    {formatWindow(booking.scheduled_start, booking.scheduled_end)}
                  </Text>
                  <Text style={styles.body} numberOfLines={2}>
                    {serviceNames || 'Service to confirm'}
                  </Text>
                  <Text style={styles.caption} numberOfLines={1}>
                    {booking.customer_name ?? 'Customer'}
                    {booking.addresses ? ` · ${booking.addresses.area ?? booking.addresses.line1}` : ''}
                    {` · ${crew.length} assigned`}
                  </Text>
                  {crew.length ? (
                    <Text style={styles.caption}>
                      {crew
                        .map(
                          (row) =>
                            `${row.crew_role === 'lead' ? 'Lead' : 'Helper'}: ${names.get(row.technician_id) ?? 'Technician'}`,
                        )
                        .join(' · ')}
                    </Text>
                  ) : (
                    <Text style={styles.warn}>No cleaner assigned yet</Text>
                  )}
                </Pressable>

                {open ? (
                  <View style={styles.panel}>
                    <Text style={styles.panelTitle}>Choose a technician</Text>
                    {eligibleQuery.isLoading ? (
                      <ActivityIndicator color={colors.green500} />
                    ) : eligibleQuery.error ? (
                      <Text style={styles.caption}>{eligibleQuery.error.message}</Text>
                    ) : eligibleQuery.data?.length ? (
                      eligibleQuery.data.map((tech) => (
                        <View key={tech.technician_id} style={styles.techRow}>
                          <View style={styles.rowText}>
                            <Text style={styles.body}>{tech.display_name}</Text>
                            <Text style={styles.caption}>
                              {skills.get(tech.technician_id)?.join(', ') || 'No skills listed'}
                            </Text>
                            <Text style={styles.caption}>{formatLoad(load.get(tech.technician_id))}</Text>
                            <Text style={tech.eligible ? styles.available : styles.caption}>
                              {tech.eligible
                                ? 'Available'
                                : (tech.reason ?? 'Not available for this job')}
                            </Text>
                          </View>
                          <View style={styles.actions}>
                            <Button
                              label="Lead"
                              onPress={() =>
                                assign.mutate({
                                  bookingId: booking.id,
                                  technicianId: tech.technician_id,
                                  crewRole: 'lead',
                                })
                              }
                              disabled={!tech.eligible || assign.isPending}
                            />
                            <Button
                              label="Helper"
                              variant="secondary"
                              onPress={() =>
                                assign.mutate({
                                  bookingId: booking.id,
                                  technicianId: tech.technician_id,
                                  crewRole: 'helper',
                                })
                              }
                              disabled={!tech.eligible || assign.isPending}
                            />
                          </View>
                        </View>
                      ))
                    ) : (
                      <Text style={styles.caption}>No technicians found.</Text>
                    )}
                  </View>
                ) : null}
              </View>
            );
          })}
          {!bookings.length ? (
            <View style={styles.empty}>
              <Text style={styles.bodyStrong}>Nothing to dispatch</Text>
              <Text style={styles.caption}>
                New and scheduled bookings appear here. Pull down to refresh.
              </Text>
            </View>
          ) : null}
        </ScrollView>
      )}
    </Screen>
  );
}

export default function DispatchScreen() {
  return (
    <RequireRole roles={['manager', 'admin']}>
      <DispatchContent />
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  content: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  cardHead: { padding: space[4], gap: space[1] },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  rowText: { flex: 1, gap: 2 },
  reference: { ...text.bodyM },
  when: { ...text.caption, color: colors.green700 },
  body: { ...text.body },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  warn: { ...text.caption, color: colors.error },
  available: { ...text.caption, color: colors.green700 },
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11 },
  headRight: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space[1] },
  newBeacon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.successBg,
  },
  newDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green500 },
  newText: { ...text.caption, fontSize: 11, color: colors.green700, fontFamily: text.bodyM.fontFamily, textTransform: 'uppercase' },
  overdueBeacon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.errorBg,
  },
  overdueDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.error },
  overdueText: { ...text.caption, fontSize: 11, color: colors.error, fontFamily: text.bodyM.fontFamily, textTransform: 'uppercase' },
  panel: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    padding: space[4],
    gap: space[2],
    backgroundColor: colors.bg,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
  },
  panelTitle: { ...text.caption, color: colors.textMuted, textTransform: 'uppercase' },
  techRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingVertical: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  actions: { flexDirection: 'row', gap: space[2] },
  empty: { alignItems: 'center', gap: space[1], padding: space[6] },
});
