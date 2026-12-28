import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { RequireRole } from '@/components/require-role';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { formatDay, formatMoney } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { statusChip } from '@/lib/status';
import { colors, radius, shadow, space, text } from '@/theme';

const STAGE_LABELS: Record<string, string> = {
  lead: 'Lead',
  contacted: 'Contacted',
  proposal: 'Proposal',
  won: 'Won',
  lost: 'Lost',
};

type Lead = {
  id: string;
  name: string;
  phone: string | null;
  stage: string;
  customer_id: string | null;
};

type Proposal = {
  id: string;
  lead_id: string;
  title: string | null;
  amount: number;
  status: string;
  bookings: { reference: string; status: string; scheduled_start: string } | null;
};

async function fetchSalesCustomers() {
  const [leadsRes, proposalsRes] = await Promise.all([
    supabase
      .from('sales_leads' as never)
      .select('id, name, phone, stage, customer_id')
      .order('updated_at', { ascending: false }),
    supabase
      .from('sales_proposals' as never)
      .select('id, lead_id, title, amount, status, bookings(reference, status, scheduled_start)')
      .order('created_at', { ascending: false }),
  ]);
  const failure = leadsRes.error ?? proposalsRes.error;
  if (failure) throw new Error(failure.message);
  return {
    leads: (leadsRes.data ?? []) as unknown as Lead[],
    proposals: (proposalsRes.data ?? []) as unknown as Proposal[],
  };
}

function RelationsCustomersContent() {
  const router = useRouter();
  return (
    <Screen title="Customers" subtitle="Find a customer and open their chat">
      <View style={styles.empty}>
        <Text style={styles.bodyStrong}>Customer search</Text>
        <Text style={styles.caption}>
          Open Inbox to find a customer ticket or chat. A full customer list will come next.
        </Text>
        <Button label="Open Inbox" onPress={() => router.push('/support' as never)} />
      </View>
    </Screen>
  );
}

function CustomersContent() {
  const { profile, role } = useAuth();
  const router = useRouter();
  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['sales', 'customers', profile?.id],
    enabled: !!profile,
    queryFn: fetchSalesCustomers,
  });

  if (role === 'customer_relations') return <RelationsCustomersContent />;

  const leads = data?.leads ?? [];
  const proposals = data?.proposals ?? [];

  return (
    <Screen title="Customers" subtitle="Your leads and their bookings">
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load customers.</Text>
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
          {leads.map((lead) => {
            const leadProposals = proposals.filter((row) => row.lead_id === lead.id);
            return (
              <View key={lead.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={styles.rowText}>
                    <Text style={styles.bodyStrong}>{lead.name}</Text>
                    <Text style={styles.caption}>
                      {lead.phone ?? 'No phone'} · {STAGE_LABELS[lead.stage] ?? lead.stage}
                      {lead.customer_id ? ' · linked account' : ''}
                    </Text>
                  </View>
                </View>
                {leadProposals.length ? (
                  leadProposals.map((row) => {
                    const chip = row.bookings ? statusChip(row.bookings.status) : null;
                    return (
                      <View key={row.id} style={styles.proposalRow}>
                        <View style={styles.rowText}>
                          <Text style={styles.body}>{row.title ?? 'Proposal'}</Text>
                          <Text style={styles.caption}>
                            {formatMoney(Number(row.amount))} · proposal {row.status}
                          </Text>
                          {row.bookings ? (
                            <Text style={styles.caption}>
                              {row.bookings.reference} · {formatDay(row.bookings.scheduled_start)}
                            </Text>
                          ) : (
                            <Text style={styles.caption}>No booking linked</Text>
                          )}
                        </View>
                        {chip ? (
                          <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                            <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  })
                ) : (
                  <Text style={styles.caption}>No proposals yet.</Text>
                )}
              </View>
            );
          })}
          {!leads.length ? (
            <View style={styles.empty}>
              <Text style={styles.bodyStrong}>No customers yet</Text>
              <Text style={styles.caption}>Leads you add appear here with their proposals.</Text>
            </View>
          ) : null}
        </ScrollView>
      )}
    </Screen>
  );
}

export default function CustomersScreen() {
  return (
    <RequireRole roles={['customer_relations', 'sales_operator', 'manager', 'admin']}>
      <CustomersContent />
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
  body: { ...text.body },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  proposalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11 },
  empty: { alignItems: 'center', gap: space[1], padding: space[6] },
});
