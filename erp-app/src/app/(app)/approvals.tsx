import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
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
import { formatDay, formatMoney, formatWindow } from '@/lib/format';
import { callRpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { statusChip } from '@/lib/status';
import { colors, radius, shadow, space, text } from '@/theme';

type PendingBooking = {
  id: string;
  reference: string;
  status: string;
  scheduled_start: string;
  scheduled_end: string;
  customer_name: string | null;
  customer_phone: string | null;
};

type Cancellation = {
  id: string;
  booking_id: string;
  reason: string;
  created_at: string;
  bookings: { reference: string; customer_name: string | null; status: string } | null;
};

type Quote = {
  id: string;
  booking_id: string | null;
  description: string | null;
  created_at: string;
  bookings: { reference: string; customer_name: string | null } | null;
};

type Inspection = {
  id: string;
  booking_id: string | null;
  status: string;
  required_note: string | null;
  created_at: string;
  bookings: { reference: string; customer_name: string | null } | null;
};

type SalesProposal = {
  id: string;
  title: string | null;
  description: string | null;
  amount: number;
  created_at: string;
  sales_leads: { name: string } | null;
};

async function fetchApprovals() {
  const [bookingsRes, cancellationsRes, quotesRes, inspectionsRes, proposalsRes] =
    await Promise.all([
    supabase
      .from('bookings')
      .select(
        'id, reference, status, scheduled_start, scheduled_end, customer_name, customer_phone',
      )
      .in('status', ['requested', 'awaiting_confirmation'])
      .order('scheduled_start', { ascending: true }),
    supabase
      .from('cancellation_requests')
      .select('id, booking_id, reason, created_at, bookings(reference, customer_name, status)')
      .eq('status', 'pending')
      .order('created_at', { ascending: true }),
    supabase
      .from('quotes')
      .select('id, booking_id, description, created_at, bookings(reference, customer_name)')
      .eq('status', 'requested')
      .order('created_at', { ascending: true }),
    supabase
      .from('inspections')
      .select('id, booking_id, status, required_note, created_at, bookings(reference, customer_name)')
      .not('status', 'in', '(submitted,withdrawn)')
      .order('created_at', { ascending: true }),
    supabase
      .from('sales_proposals' as never)
      .select('id, title, description, amount, created_at, sales_leads(name)')
      .eq('status', 'proposed')
      .order('created_at', { ascending: true }),
  ]);
  const failure =
    bookingsRes.error ??
    cancellationsRes.error ??
    quotesRes.error ??
    inspectionsRes.error ??
    proposalsRes.error;
  if (failure) throw new Error(failure.message);
  return {
    bookings: (bookingsRes.data ?? []) as unknown as PendingBooking[],
    cancellations: (cancellationsRes.data ?? []) as unknown as Cancellation[],
    quotes: (quotesRes.data ?? []) as unknown as Quote[],
    inspections: (inspectionsRes.data ?? []) as unknown as Inspection[],
    proposals: (proposalsRes.data ?? []) as unknown as SalesProposal[],
  };
}

function ApprovalsContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['approvals'],
    queryFn: fetchApprovals,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['approvals'] }),
      queryClient.invalidateQueries({ queryKey: ['home'] }),
      queryClient.invalidateQueries({ queryKey: ['jobs'] }),
    ]);
  };

  const confirmBooking = useMutation({
    mutationFn: async (bookingId: string) => {
      const { error: rpcError } = await supabase.rpc('confirm_booking', {
        p_booking: bookingId,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not confirm the booking', mutationError.message),
  });

  const decideCancellation = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error: rpcError } = await supabase.rpc('decide_cancellation_request', {
        p_request: id,
        p_approve: approve,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not save the decision', mutationError.message),
  });

  const recordQuote = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'accepted' | 'declined' }) => {
      const { error: updateError } = await supabase
        .from('quotes')
        .update({ status, responded_at: new Date().toISOString() })
        .eq('id', id);
      if (updateError) throw new Error(updateError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not save the quote answer', mutationError.message),
  });

  const decideProposal = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error: rpcError } = await callRpc('decide_sales_proposal', {
        p_proposal: id,
        p_approve: approve,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not save the proposal decision', mutationError.message),
  });

  const bookings = data?.bookings ?? [];
  const cancellations = data?.cancellations ?? [];
  const quotes = data?.quotes ?? [];
  const inspections = data?.inspections ?? [];
  const proposals = data?.proposals ?? [];

  return (
    <Screen title="Approvals" subtitle="Bookings, cancellations, quotes and inspections">
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load approvals.</Text>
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
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Bookings to confirm</Text>
            {bookings.length ? (
              bookings.map((booking) => {
                const chip = statusChip(booking.status);
                return (
                  <View key={booking.id} style={styles.item}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.bodyStrong}>{booking.reference}</Text>
                      <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                        <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
                      </View>
                    </View>
                    <Text style={styles.caption}>
                      {formatDay(booking.scheduled_start)} ·{' '}
                      {formatWindow(booking.scheduled_start, booking.scheduled_end)} ·{' '}
                      {booking.customer_name ?? 'Customer'}
                      {booking.customer_phone ? ` · ${booking.customer_phone}` : ''}
                    </Text>
                    <View style={styles.actions}>
                      <Button
                        label="Confirm booking"
                        onPress={() => confirmBooking.mutate(booking.id)}
                        loading={confirmBooking.isPending}
                      />
                      <Button
                        label="Open"
                        variant="secondary"
                        onPress={() => router.push(`/jobs/${booking.id}` as Href)}
                      />
                    </View>
                  </View>
                );
              })
            ) : (
              <Text style={styles.caption}>No bookings are waiting for confirmation.</Text>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Cancellation requests</Text>
            {cancellations.length ? (
              cancellations.map((row) => (
                <View key={row.id} style={styles.item}>
                  <Text style={styles.bodyStrong}>
                    {row.bookings?.reference ?? 'Booking'} ·{' '}
                    {row.bookings?.customer_name ?? 'Customer'}
                  </Text>
                  <Text style={styles.caption}>
                    {formatDay(row.created_at)} · {row.reason}
                  </Text>
                  <View style={styles.actions}>
                    <Button
                      label="Approve cancellation"
                      onPress={() => decideCancellation.mutate({ id: row.id, approve: true })}
                      loading={decideCancellation.isPending}
                    />
                    <Button
                      label="Decline"
                      variant="secondary"
                      onPress={() => decideCancellation.mutate({ id: row.id, approve: false })}
                      disabled={decideCancellation.isPending}
                    />
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.caption}>No cancellation requests.</Text>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Quotes awaiting an answer</Text>
            {quotes.length ? (
              quotes.map((quote) => (
                <View key={quote.id} style={styles.item}>
                  <Text style={styles.bodyStrong}>
                    {quote.bookings?.reference ?? 'Booking'} ·{' '}
                    {quote.bookings?.customer_name ?? 'Customer'}
                  </Text>
                  <Text style={styles.caption}>{quote.description ?? 'Quote requested'}</Text>
                  <View style={styles.actions}>
                    <Button
                      label="Customer accepted"
                      onPress={() => recordQuote.mutate({ id: quote.id, status: 'accepted' })}
                      loading={recordQuote.isPending}
                    />
                    <Button
                      label="Customer declined"
                      variant="secondary"
                      onPress={() => recordQuote.mutate({ id: quote.id, status: 'declined' })}
                      disabled={recordQuote.isPending}
                    />
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.caption}>No quotes are waiting.</Text>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sales proposals</Text>
            {proposals.length ? (
              proposals.map((row) => (
                <View key={row.id} style={styles.item}>
                  <Text style={styles.bodyStrong}>
                    {row.sales_leads?.name ?? 'Lead'} · {formatMoney(Number(row.amount))}
                  </Text>
                  <Text style={styles.caption}>
                    {row.title ?? 'Proposal'}
                    {row.description ? ` · ${row.description}` : ''}
                  </Text>
                  <View style={styles.actions}>
                    <Button
                      label="Confirm proposal"
                      onPress={() => decideProposal.mutate({ id: row.id, approve: true })}
                      loading={decideProposal.isPending}
                    />
                    <Button
                      label="Decline"
                      variant="secondary"
                      onPress={() => decideProposal.mutate({ id: row.id, approve: false })}
                      disabled={decideProposal.isPending}
                    />
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.caption}>No sales proposals are waiting.</Text>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Inspections waiting</Text>
            {inspections.length ? (
              inspections.map((row) => (
                <View key={row.id} style={styles.item}>
                  <Text style={styles.bodyStrong}>
                    {row.bookings?.reference ?? 'Booking'} · {row.status.replaceAll('_', ' ')}
                  </Text>
                  <Text style={styles.caption}>
                    {row.bookings?.customer_name ?? 'Customer'}
                    {row.required_note ? ` · ${row.required_note}` : ''}
                  </Text>
                  <Button
                    label="Open inspection"
                    variant="secondary"
                    onPress={() => router.push(`/inspections/${row.id}` as Href)}
                  />
                </View>
              ))
            ) : (
              <Text style={styles.caption}>No inspections are waiting.</Text>
            )}
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

export default function ApprovalsScreen() {
  return (
    <RequireRole roles={['manager', 'admin']}>
      <ApprovalsContent />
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
    gap: space[3],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  cardTitle: { ...text.h3 },
  item: { gap: space[2], paddingTop: space[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11 },
});
