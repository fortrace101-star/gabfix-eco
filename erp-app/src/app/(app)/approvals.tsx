import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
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
import { TextField } from '@/components/ui/text-field';
import { formatDay, formatMoney, formatWindow } from '@/lib/format';
import { statusChip } from '@/lib/status';
import { callRpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, font, radius, shadow, space, text } from '@/theme';

type Cancellation = {
  id: string;
  booking_id: string;
  reason: string;
  created_at: string;
  bookings: {
    reference: string;
    customer_name: string | null;
    status: string;
    scheduled_start: string | null;
    scheduled_end: string | null;
  } | null;
};

type Quote = {
  id: string;
  booking_id: string | null;
  description: string | null;
  status: string;
  quoted_amount: number | null;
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
  const [cancellationsRes, quotesRes, inspectionsRes, proposalsRes] = await Promise.all([
    supabase
      .from('cancellation_requests')
      .select(
        'id, booking_id, reason, created_at, bookings(reference, customer_name, status, scheduled_start, scheduled_end)',
      )
      .eq('status', 'pending')
      .order('created_at', { ascending: true }),
    supabase
      .from('quotes')
      .select('id, booking_id, description, status, quoted_amount, created_at, bookings(reference, customer_name)')
      .in('status', ['requested', 'quoted'])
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
    cancellationsRes.error ??
    quotesRes.error ??
    inspectionsRes.error ??
    proposalsRes.error;
  if (failure) throw new Error(failure.message);
  return {
    cancellations: (cancellationsRes.data ?? []) as unknown as Cancellation[],
    quotes: (quotesRes.data ?? []) as unknown as Quote[],
    inspections: (inspectionsRes.data ?? []) as unknown as Inspection[],
    proposals: (proposalsRes.data ?? []) as unknown as SalesProposal[],
  };
}

function ApprovalsContent() {
  const router = useRouter();
  const { profile } = useAuth();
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

  // Same as the desktop console: the desk opens an inspection, the customer answers
  // the quote themselves in the client app. Staff never accept or decline for them.
  const requestInspection = useMutation({
    mutationFn: async ({ id, bookingId }: { id: string; bookingId: string }) => {
      const { error: insertError } = await supabase.from('inspections').insert({
        quote_id: id,
        booking_id: bookingId,
        required_by: profile?.id ?? '',
        status: 'required',
      });
      if (insertError) throw new Error(insertError.message);
      const { error: quoteError } = await supabase
        .from('quotes')
        .update({ inspection_required: true, status: 'inspection_required' })
        .eq('id', id);
      if (quoteError) throw new Error(quoteError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not request the inspection', mutationError.message),
  });

  const sendQuotePrice = useMutation({
    mutationFn: async ({ id, amount, preparedBy }: { id: string; amount: number; preparedBy: string }) => {
      const { error: updateError } = await supabase
        .from('quotes')
        .update({
          quoted_amount: amount,
          quoted_at: new Date().toISOString(),
          prepared_by: preparedBy,
          status: 'quoted',
        })
        .eq('id', id);
      if (updateError) throw new Error(updateError.message);
    },
    onSuccess: refresh,
    onError: (mutationError) => Alert.alert('Could not send the price', mutationError.message),
  });

  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [group, setGroup] = useState<'all' | 'cancellations' | 'quotes' | 'proposals' | 'inspections'>('all');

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

  const cancellations = data?.cancellations ?? [];
  const quotes = data?.quotes ?? [];
  const inspections = data?.inspections ?? [];
  const proposals = data?.proposals ?? [];
  const groups: { key: typeof group; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: cancellations.length + quotes.length + proposals.length + inspections.length },
    { key: 'cancellations', label: 'Cancellations', count: cancellations.length },
    { key: 'quotes', label: 'Quotes', count: quotes.length },
    { key: 'proposals', label: 'Proposals', count: proposals.length },
    { key: 'inspections', label: 'Inspections', count: inspections.length },
  ];
  const show = (key: typeof group) => group === 'all' || group === key;

  return (
    <Screen title="Approvals" subtitle="Grouped by type. Decide each item here.">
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
          <View style={styles.chips}>
            {groups.map((item) => {
              const active = group === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setGroup(item.key)}
                  style={[styles.filterChip, active && styles.filterChipActive]}>
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {item.label} ({item.count})
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {show('cancellations') ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Cancellation requests</Text>
              {cancellations.length ? (
                cancellations.map((row) => (
                  <View key={row.id} style={styles.item}>
                    <Text style={styles.bodyStrong}>
                      {row.bookings?.reference ?? 'Booking'} ·{' '}
                      {row.bookings?.customer_name ?? 'Customer'}
                    </Text>
                    {row.bookings?.scheduled_start ? (
                      <Text style={styles.caption}>
                        Booked for {formatDay(row.bookings.scheduled_start)}{' '}
                        {formatWindow(row.bookings.scheduled_start, row.bookings.scheduled_end ?? row.bookings.scheduled_start)}
                        {' · '}
                        {statusChip(row.bookings.status).label}
                      </Text>
                    ) : null}
                    <Text style={styles.caption}>
                      Asked {formatDay(row.created_at)} · Reason: {row.reason}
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
          ) : null}

          {show('quotes') ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Quotes awaiting an answer</Text>
            {quotes.length ? (
              quotes.map((quote) => (
                <View key={quote.id} style={styles.item}>
                  <Text style={styles.bodyStrong}>
                    {quote.bookings?.reference ?? 'Booking'} ·{' '}
                    {quote.bookings?.customer_name ?? 'Customer'}
                  </Text>
                  <Text style={styles.caption}>
                    Asked {formatDay(quote.created_at)} · {quote.description ?? 'Quote requested'}
                  </Text>
                  {quote.status === 'requested' ? (
                    <>
                      <TextField
                        label="Price (UGX)"
                        value={priceDrafts[quote.id] ?? ''}
                        onChangeText={(text) => setPriceDrafts((drafts) => ({ ...drafts, [quote.id]: text }))}
                        keyboardType="decimal-pad"
                        placeholder="e.g. 120000"
                      />
                      <View style={styles.actions}>
                        <Button
                          label="Send price"
                          loading={sendQuotePrice.isPending}
                          onPress={() => {
                            const amount = Number((priceDrafts[quote.id] ?? '').replace(',', '.'));
                            if (!Number.isFinite(amount) || amount <= 0) {
                              Alert.alert('Check the price', 'Enter a positive price.');
                              return;
                            }
                            sendQuotePrice.mutate({ id: quote.id, amount, preparedBy: profile?.id ?? '' });
                          }}
                        />
                        <Button
                          label="Request inspection"
                          variant="secondary"
                          loading={requestInspection.isPending}
                          disabled={!quote.booking_id || requestInspection.isPending}
                          onPress={() => {
                            if (!quote.booking_id) return;
                            Alert.alert(
                              'Request an inspection?',
                              'An inspector will visit the job before we can price it.',
                              [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Request',
                                  onPress: () =>
                                    requestInspection.mutate({
                                      id: quote.id,
                                      bookingId: quote.booking_id ?? '',
                                    }),
                                },
                              ],
                            );
                          }}
                        />
                      </View>
                    </>
                  ) : (
                    <>
                      <Text style={styles.caption}>
                        Price sent: {quote.quoted_amount != null ? formatMoney(Number(quote.quoted_amount)) : '—'}
                      </Text>
                      <Text style={styles.caption}>
                        Waiting for the customer to accept or decline in the app.
                      </Text>
                    </>
                  )}
                </View>
              ))
            ) : (
              <Text style={styles.caption}>No quotes are waiting.</Text>
            )}
          </View>
          ) : null}

          {show('proposals') ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sales proposals</Text>
            {proposals.length ? (
              proposals.map((row) => (
                <View key={row.id} style={styles.item}>
                  <Text style={styles.bodyStrong}>
                    {row.sales_leads?.name ?? 'Lead'} · {formatMoney(Number(row.amount))}
                  </Text>
                  <Text style={styles.caption}>
                    Asked {formatDay(row.created_at)} · {row.title ?? 'Proposal'}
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
          ) : null}

          {show('inspections') ? (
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
                    {` · Waiting since ${formatDay(row.created_at)}`}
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
          ) : null}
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  filterChip: {
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterChipActive: { backgroundColor: colors.green500, borderColor: colors.green500 },
  filterChipText: { ...text.caption },
  filterChipTextActive: { ...text.caption, color: colors.surface, fontFamily: font.bodySemi },
});
