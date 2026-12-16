import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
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
import { formatDay, formatMoney, formatTime } from '@/lib/format';
import { callRpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

type CostLine = {
  id: string;
  booking_id: string;
  reference: string;
  description: string;
  amount: number;
  status: 'submitted' | 'approved' | 'rejected';
  entered_by_name: string | null;
  created_at: string;
};

type CostJob = {
  booking_id: string;
  reference: string;
  customer_name: string | null;
  status: string;
  scheduled_start: string;
  revenue: number;
  costs: number;
  pending_costs: number;
  technicians: string | null;
  commission_rate: number;
  commission: number;
  commission_ready: boolean;
};

type Handover = {
  id: string;
  amount: number;
  note: string | null;
  created_at: string;
  confirmed_at: string | null;
  technician_profiles: { display_name: string } | null;
};

type Dispute = {
  id: string;
  expected_amount: number;
  received_amount: number;
  technician_note: string | null;
  created_at: string;
  technician_profiles: { display_name: string } | null;
};

type CommissionEntry = {
  id: string;
  amount: number;
  status: string;
  computed_at: string;
  sales_leads: { name: string } | null;
};

type Segment = 'costs' | 'commission' | 'cash';
const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'costs', label: 'Costs' },
  { key: 'commission', label: 'Commission' },
  { key: 'cash', label: 'Cash' },
];

async function fetchMoney() {
  const [overviewRes, linesRes, handoversRes, disputesRes, commissionsRes] = await Promise.all([
    supabase.rpc('job_cost_overview'),
    supabase.rpc('job_cost_lines'),
    supabase
      .from('cash_handovers')
      .select(
        'id, amount, note, created_at, confirmed_at, technician_profiles(display_name)',
      )
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('cash_disputes')
      .select(
        'id, expected_amount, received_amount, technician_note, created_at, technician_profiles(display_name)',
      )
      .eq('status', 'open')
      .order('created_at', { ascending: false }),
    supabase
      .from('commission_entries' as never)
      .select('id, amount, status, computed_at, sales_leads(name)')
      .order('computed_at', { ascending: false }),
  ]);

  const failure =
    overviewRes.error ??
    linesRes.error ??
    handoversRes.error ??
    disputesRes.error ??
    commissionsRes.error;
  if (failure) throw new Error(failure.message);

  return {
    jobs: (overviewRes.data ?? []) as unknown as CostJob[],
    lines: (linesRes.data ?? []) as unknown as CostLine[],
    handovers: (handoversRes.data ?? []) as unknown as Handover[],
    disputes: (disputesRes.data ?? []) as unknown as Dispute[],
    commissions: (commissionsRes.data ?? []) as unknown as CommissionEntry[],
  };
}

function MoneyContent() {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [segment, setSegment] = useState<Segment>('costs');
  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['money'],
    queryFn: fetchMoney,
  });

  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: ['money'] });
    }, [queryClient]),
  );

  const decideCost = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error: rpcError } = await supabase.rpc('decide_job_cost', {
        p_cost: id,
        p_approve: approve,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['money'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]);
    },
    onError: (mutationError) => Alert.alert('Could not save the decision', mutationError.message),
  });

  const approveHandover = useMutation({
    mutationFn: async (id: string) => {
      const { error: rpcError } = await supabase.rpc('approve_cash_handover', {
        p_handover: id,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['money'] }),
        queryClient.invalidateQueries({ queryKey: ['cash'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]);
    },
    onError: (mutationError) => Alert.alert('Could not confirm the handover', mutationError.message),
  });

  const resolveDispute = useMutation({
    mutationFn: async (id: string) => {
      const { error: updateError } = await supabase
        .from('cash_disputes')
        .update({
          status: 'resolved',
          resolved_by: profile?.id,
          resolved_at: new Date().toISOString(),
          resolution_reason: 'Resolved by the desk in the ERP app.',
        } as never)
        .eq('id', id);
      if (updateError) throw new Error(updateError.message);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['money'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]);
    },
    onError: (mutationError) => Alert.alert('Could not resolve the dispute', mutationError.message),
  });

  const decideCommission = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error: rpcError } = await callRpc('decide_commission_entry', {
        p_entry: id,
        p_approve: approve,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['money'] }),
        queryClient.invalidateQueries({ queryKey: ['sales'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]);
    },
    onError: (mutationError) => Alert.alert('Could not save the decision', mutationError.message),
  });

  const payCommission = useMutation({
    mutationFn: async (id: string) => {
      const { error: rpcError } = await callRpc('pay_commission_entry', { p_entry: id });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['money'] }),
        queryClient.invalidateQueries({ queryKey: ['sales'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]);
    },
    onError: (mutationError) => Alert.alert('Could not mark paid', mutationError.message),
  });

  const jobs = data?.jobs ?? [];
  const lines = data?.lines ?? [];
  const pendingLines = lines.filter((line) => line.status === 'submitted');
  const readyJobs = jobs.filter((job) => job.commission_ready);
  const commissionDue = readyJobs.reduce((sum, job) => sum + Number(job.commission), 0);
  const unconfirmed = (data?.handovers ?? []).filter((row) => !row.confirmed_at);
  const heldTotal = unconfirmed.reduce((sum, row) => sum + Number(row.amount), 0);

  return (
    <Screen title="Money" subtitle="Job costs, commission and cash">
      <View style={styles.segment}>
        {SEGMENTS.map((item) => {
          const active = segment === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setSegment(item.key)}
              style={[styles.segmentItem, active && styles.segmentItemOn]}>
              <Text style={[styles.segmentText, active && styles.segmentTextOn]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load money records.</Text>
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
          {segment === 'costs' ? (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Costs waiting for a decision</Text>
                {pendingLines.length ? (
                  pendingLines.map((line) => (
                    <View key={line.id} style={styles.item}>
                      <Text style={styles.bodyStrong}>{line.description}</Text>
                      <Text style={styles.caption}>
                        {line.reference} · {formatMoney(Number(line.amount))} ·{' '}
                        {line.entered_by_name ?? 'Desk'}
                      </Text>
                      <View style={styles.actions}>
                        <Button
                          label="Approve"
                          onPress={() => decideCost.mutate({ id: line.id, approve: true })}
                          loading={decideCost.isPending}
                        />
                        <Button
                          label="Reject"
                          variant="secondary"
                          onPress={() => decideCost.mutate({ id: line.id, approve: false })}
                          disabled={decideCost.isPending}
                        />
                      </View>
                    </View>
                  ))
                ) : (
                  <Text style={styles.caption}>No costs are waiting for a decision.</Text>
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Recent cost lines</Text>
                {lines.slice(0, 15).map((line) => (
                  <View key={line.id} style={styles.rowBetween}>
                    <View style={styles.rowText}>
                      <Text style={styles.body}>{line.description}</Text>
                      <Text style={styles.caption}>
                        {line.reference} · {line.status}
                      </Text>
                    </View>
                    <Text style={styles.amount}>{formatMoney(Number(line.amount))}</Text>
                  </View>
                ))}
                {!lines.length ? (
                  <Text style={styles.caption}>No job costs have been recorded.</Text>
                ) : null}
              </View>
            </>
          ) : null}

          {segment === 'commission' ? (
            <>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>Ready to pay</Text>
                <Text style={styles.statValue}>{formatMoney(commissionDue)}</Text>
                <Text style={styles.caption}>
                  {readyJobs.length} completed job{readyJobs.length === 1 ? '' : 's'} with all costs
                  approved
                </Text>
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Technician commission</Text>
                {readyJobs.map((job) => (
                  <View key={job.booking_id} style={styles.rowBetween}>
                    <View style={styles.rowText}>
                      <Text style={styles.body}>{job.reference}</Text>
                      <Text style={styles.caption}>
                        {job.technicians ?? 'Unassigned'} · {job.commission_rate}% of{' '}
                        {formatMoney(Number(job.revenue))}
                      </Text>
                    </View>
                    <Text style={styles.amount}>{formatMoney(Number(job.commission))}</Text>
                  </View>
                ))}
                {!readyJobs.length ? (
                  <Text style={styles.caption}>No technician commission is ready to pay.</Text>
                ) : null}
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Sales commission</Text>
                {(data?.commissions ?? []).map((row) => (
                  <View key={row.id} style={styles.item}>
                    <View style={styles.rowBetween}>
                      <View style={styles.rowText}>
                        <Text style={styles.body}>{row.sales_leads?.name ?? 'Deal'}</Text>
                        <Text style={styles.caption}>
                          {formatDay(row.computed_at)} · {row.status}
                        </Text>
                      </View>
                      <Text style={styles.amount}>{formatMoney(Number(row.amount))}</Text>
                    </View>
                    {row.status === 'pending' ? (
                      <View style={styles.actions}>
                        <Button
                          label="Approve"
                          onPress={() => decideCommission.mutate({ id: row.id, approve: true })}
                          loading={decideCommission.isPending}
                        />
                        <Button
                          label="Reject"
                          variant="secondary"
                          onPress={() => decideCommission.mutate({ id: row.id, approve: false })}
                          disabled={decideCommission.isPending}
                        />
                      </View>
                    ) : null}
                    {row.status === 'approved' ? (
                      <Button
                        label="Mark paid"
                        onPress={() => payCommission.mutate(row.id)}
                        loading={payCommission.isPending}
                      />
                    ) : null}
                  </View>
                ))}
                {!data?.commissions.length ? (
                  <Text style={styles.caption}>
                    Sales commission entries appear when a lead is marked Won.
                  </Text>
                ) : null}
              </View>
            </>
          ) : null}

          {segment === 'cash' ? (
            <>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>Cash held by technicians</Text>
                <Text style={styles.statValue}>{formatMoney(heldTotal)}</Text>
                <Text style={styles.caption}>
                  {unconfirmed.length} handover{unconfirmed.length === 1 ? '' : 's'} waiting for
                  confirmation
                </Text>
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Handovers</Text>
                {(data?.handovers ?? []).slice(0, 15).map((row) => (
                  <View key={row.id} style={styles.item}>
                    <View style={styles.rowBetween}>
                      <View style={styles.rowText}>
                        <Text style={styles.bodyStrong}>
                          {row.technician_profiles?.display_name ?? 'Technician'}
                        </Text>
                        <Text style={styles.caption}>
                          {formatDay(row.created_at)} · {formatTime(row.created_at)}
                          {row.note ? ` · ${row.note}` : ''}
                        </Text>
                      </View>
                      <Text style={styles.amount}>{formatMoney(Number(row.amount))}</Text>
                    </View>
                    {row.confirmed_at ? (
                      <Text style={styles.confirmed}>
                        Confirmed {formatTime(row.confirmed_at)}
                      </Text>
                    ) : (
                      <Button
                        label="Confirm handover"
                        variant="secondary"
                        onPress={() => approveHandover.mutate(row.id)}
                        loading={approveHandover.isPending}
                      />
                    )}
                  </View>
                ))}
                {!data?.handovers.length ? (
                  <Text style={styles.caption}>No handovers recorded.</Text>
                ) : null}
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Open cash disputes</Text>
                {(data?.disputes ?? []).map((row) => (
                  <View key={row.id} style={styles.item}>
                    <Text style={styles.bodyStrong}>
                      {row.technician_profiles?.display_name ?? 'Technician'}
                    </Text>
                    <Text style={styles.caption}>
                      Expected {formatMoney(Number(row.expected_amount))} · counted{' '}
                      {formatMoney(Number(row.received_amount))}
                      {row.technician_note ? ` · ${row.technician_note}` : ''}
                    </Text>
                    <Button
                      label="Mark resolved"
                      variant="secondary"
                      onPress={() => resolveDispute.mutate(row.id)}
                      loading={resolveDispute.isPending}
                    />
                  </View>
                ))}
                {!data?.disputes.length ? (
                  <Text style={styles.caption}>No open cash disputes.</Text>
                ) : null}
              </View>
            </>
          ) : null}
        </ScrollView>
      )}
    </Screen>
  );
}

export default function MoneyScreen() {
  return (
    <RequireRole roles={['admin']}>
      <MoneyContent />
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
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
  segmentItem: { flex: 1, minHeight: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  segmentItemOn: { backgroundColor: colors.yellow500 },
  segmentText: { ...text.caption, color: colors.text },
  segmentTextOn: { color: colors.green900 },
  content: { padding: space[4], paddingTop: 0, gap: space[3], paddingBottom: space[8] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[3],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  statCard: {
    backgroundColor: colors.green900,
    borderRadius: radius.card,
    padding: space[5],
    gap: space[1],
  },
  statLabel: { ...text.caption, color: colors.surface },
  statValue: { ...text.h1, color: colors.surface },
  cardTitle: { ...text.h3 },
  item: { gap: space[2], paddingTop: space[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  rowText: { flex: 1, gap: 2 },
  body: { ...text.body },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  amount: { ...text.bodyM, color: colors.green700 },
  confirmed: { ...text.caption, color: colors.green700 },
  actions: { flexDirection: 'row', gap: space[2] },
});
