import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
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
import { formatDay, formatWindow } from '@/lib/format';
import { callRpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { statusChip } from '@/lib/status';
import { colors, radius, shadow, space, text } from '@/theme';

type BookingRow = {
  id: string;
  reference: string;
  status: string;
  scheduled_start: string;
  scheduled_end: string;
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

async function fetchDispatch() {
  const [bookingsRes, techsRes] = await Promise.all([
    supabase
      .from('bookings')
      .select(
        'id, reference, status, scheduled_start, scheduled_end, customer_name, addresses(line1, area), booking_items(quantity, option_name, services(name)), job_assignments(technician_id, crew_role, status)',
      )
      .in('status', ['requested', 'awaiting_confirmation', 'confirmed', 'scheduled'])
      .order('scheduled_start', { ascending: true })
      .limit(100),
    supabase.from('technician_profiles').select('user_id, display_name'),
  ]);
  const failure = bookingsRes.error ?? techsRes.error;
  if (failure) throw new Error(failure.message);
  const names = new Map(
    ((techsRes.data ?? []) as { user_id: string; display_name: string }[]).map((row) => [
      row.user_id,
      row.display_name,
    ]),
  );
  return {
    bookings: (bookingsRes.data ?? []) as unknown as BookingRow[],
    names,
  };
}

function DispatchContent() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['dispatch'],
    queryFn: fetchDispatch,
  });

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
            return (
              <View key={booking.id} style={styles.card}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => setSelectedId(open ? null : booking.id)}
                  style={styles.cardHead}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.reference}>{booking.reference}</Text>
                    <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                      <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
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
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11 },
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
