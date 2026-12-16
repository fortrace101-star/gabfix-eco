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
import { colors, radius, shadow, space, text } from '@/theme';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Waiting for admin',
  approved: 'Approved, waiting for payout',
  paid: 'Paid',
  rejected: 'Rejected',
};

type Entry = {
  id: string;
  amount: number;
  status: string;
  computed_at: string;
  sales_leads: { name: string } | null;
};

async function fetchCommission(profileId: string) {
  const { data, error } = await supabase
    .from('commission_entries' as never)
    .select('id, amount, status, computed_at, sales_leads(name)')
    .eq('owner_id', profileId)
    .order('computed_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Entry[];
}

function CommissionContent() {
  const { profile } = useAuth();
  const { data = [], error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['sales', 'commission', profile?.id],
    enabled: !!profile,
    queryFn: () => fetchCommission(profile!.id),
  });

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const thisMonth = data.filter((row) => new Date(row.computed_at).getTime() >= monthStart);
  const monthTotal = thisMonth.reduce((sum, row) => sum + Number(row.amount), 0);

  return (
    <Screen title="Commission" subtitle="Your entries and job status">
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.caption}>Could not load commission.</Text>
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
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>This month</Text>
            <Text style={styles.statValue}>{formatMoney(monthTotal)}</Text>
            <Text style={styles.caption}>
              {thisMonth.length} entr{thisMonth.length === 1 ? 'y' : 'ies'} created this month
            </Text>
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Entries</Text>
            {data.length ? (
              data.map((row) => (
                <View key={row.id} style={styles.item}>
                  <View style={styles.rowBetween}>
                    <View style={styles.rowText}>
                      <Text style={styles.body}>{row.sales_leads?.name ?? 'Deal'}</Text>
                      <Text style={styles.caption}>
                        {formatDay(row.computed_at)} · {STATUS_LABELS[row.status] ?? row.status}
                      </Text>
                    </View>
                    <Text style={styles.amount}>{formatMoney(Number(row.amount))}</Text>
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.caption}>
                A commission entry appears when one of your leads is marked Won.
              </Text>
            )}
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

export default function CommissionScreen() {
  return (
    <RequireRole roles={['sales_operator', 'admin']}>
      <CommissionContent />
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  content: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  statCard: {
    backgroundColor: colors.green900,
    borderRadius: radius.card,
    padding: space[5],
    gap: space[1],
  },
  statLabel: { ...text.caption, color: colors.surface },
  statValue: { ...text.h1, color: colors.surface },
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
  item: { paddingTop: space[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  rowText: { flex: 1, gap: 2 },
  body: { ...text.bodyM },
  caption: { ...text.caption },
  amount: { ...text.bodyM, color: colors.green700 },
});
