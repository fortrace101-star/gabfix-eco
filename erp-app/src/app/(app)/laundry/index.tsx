import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronRight, Plus, Settings2, WashingMachine } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { OfflineBanner } from '@/components/offline-banner';
import { Screen } from '@/components/ui/screen';
import { formatMoney } from '@/lib/format';
import {
  fetchLaundryOrders,
  fetchShopTakings,
  LAUNDRY_STAGES,
  promisedLabel,
  STAGE_LABELS,
  type LaundryOrderSummary,
  type LaundryStage,
} from '@/lib/laundry';
import { useAuth } from '@/store/auth';
import { colors, font, radius, shadow, space, text } from '@/theme';

type Filter = 'all' | LaundryStage;

const STAGE_COLORS: Record<LaundryStage, { bg: string; fg: string }> = {
  received: { bg: colors.infoBg, fg: colors.info },
  washing: { bg: colors.yellow50, fg: colors.yellow800 },
  drying: { bg: colors.yellow50, fg: colors.yellow800 },
  ready: { bg: colors.green50, fg: colors.green700 },
  delivered: { bg: colors.disabledBg, fg: colors.textMuted },
};

export default function LaundryHomeScreen() {
  const router = useRouter();
  const { role } = useAuth();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  const orders = useQuery({ queryKey: ['laundry', 'orders'], queryFn: fetchLaundryOrders });
  const takings = useQuery({ queryKey: ['laundry', 'takings'], queryFn: fetchShopTakings });

  const all = useMemo(() => orders.data ?? [], [orders.data]);
  const counts = useMemo(() => {
    const map = new Map<Filter, number>([['all', all.length]]);
    for (const stage of LAUNDRY_STAGES) {
      map.set(stage, all.filter((order) => order.status === stage).length);
    }
    return map;
  }, [all]);

  const openBalance = all.reduce(
    (sum, order) => (order.status === 'delivered' ? sum : sum + Number(order.balance ?? 0)),
    0,
  );

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return all.filter((order) => {
      if (filter !== 'all' && order.status !== filter) return false;
      if (!term) return true;
      return [order.reference, order.customer_name, order.customer_phone, order.walk_in_name]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [all, filter, search]);

  const canWrite = role === 'laundry_operator';

  return (
    <Screen
      title="Laundry"
      subtitle="Shop orders and takings"
      action={
        canWrite ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New laundry order"
            onPress={() => router.push('/laundry/new')}
            style={styles.newButton}>
            <Plus size={18} color={colors.surface} strokeWidth={2.4} />
            <Text style={styles.newButtonText}>New order</Text>
          </Pressable>
        ) : undefined
      }>
      <OfflineBanner />

      <View style={styles.summaryCard}>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{formatMoney(takings.data?.total ?? 0)}</Text>
          <Text style={styles.summaryLabel}>Shop cash today</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{counts.get('ready') ?? 0}</Text>
          <Text style={styles.summaryLabel}>Ready to collect</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{formatMoney(openBalance)}</Text>
          <Text style={styles.summaryLabel}>Open balance</Text>
        </View>
      </View>

      <View style={styles.searchWrap}>
        <Text
          accessibilityRole="search"
          accessibilityLabel="Search laundry orders"
          style={styles.searchHint}>
          Search
        </Text>
        <View style={styles.searchField}>
          <SearchInput value={search} onChangeText={setSearch} />
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}>
        {(['all', ...LAUNDRY_STAGES] as Filter[]).map((key) => {
          const active = filter === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(key)}
              style={[styles.chip, active && styles.chipOn]}>
              <Text style={[styles.chipText, active && styles.chipTextOn]}>
                {key === 'all' ? 'All' : STAGE_LABELS[key]} · {counts.get(key) ?? 0}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {orders.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : orders.error ? (
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>Could not load orders</Text>
          <Text style={styles.emptyBody}>{orders.error.message}</Text>
          <Pressable accessibilityRole="button" onPress={() => void orders.refetch()}>
            <Text style={styles.link}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(order) => order.id ?? ''}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={orders.isRefetching}
              onRefresh={() => {
                void orders.refetch();
                void takings.refetch();
              }}
              tintColor={colors.green500}
            />
          }
          ListHeaderComponent={canWrite ? undefined : <ReadOnlyNote />}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.emptyTitle}>
                {search.trim() ? 'No matching orders' : 'No orders in this stage'}
              </Text>
              <Text style={styles.emptyBody}>
                {search.trim()
                  ? 'Try another reference, name or phone number.'
                  : canWrite
                    ? 'Create a walk-in order with the New order button.'
                    : 'New orders will appear here as the shop records them.'}
              </Text>
            </View>
          }
          ListFooterComponent={
            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/laundry/prices')}
                style={styles.footerLink}>
                <Settings2 size={17} color={colors.green700} />
                <Text style={styles.footerLinkText}>Price list</Text>
                <ChevronRight size={16} color={colors.textMuted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/laundry/machines')}
                style={styles.footerLink}>
                <WashingMachine size={17} color={colors.green700} />
                <Text style={styles.footerLinkText}>Machines</Text>
                <ChevronRight size={16} color={colors.textMuted} />
              </Pressable>
            </View>
          }
          renderItem={({ item }) => (
            <OrderCard
              order={item}
              onPress={() => router.push({ pathname: '/laundry/[id]', params: { id: item.id ?? '' } })}
            />
          )}
        />
      )}
    </Screen>
  );
}

function SearchInput({ value, onChangeText }: { value: string; onChangeText: (v: string) => void }) {
  return (
    <TextInput
      accessibilityLabel="Search laundry orders"
      value={value}
      onChangeText={onChangeText}
      placeholder="Reference, customer or phone"
      placeholderTextColor={colors.placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      style={styles.searchInput}
    />
  );
}

function ReadOnlyNote() {
  return (
    <Text style={styles.readOnly}>
      Read-only view. Only the laundry operator can create or change shop orders.
    </Text>
  );
}

function OrderCard({ order, onPress }: { order: LaundryOrderSummary; onPress: () => void }) {
  const stage = order.status ?? 'received';
  const chip = STAGE_COLORS[stage];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${order.reference ?? ''}, ${order.customer_name ?? 'Walk-in customer'}, ${STAGE_LABELS[stage]}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.cardTop}>
        <Text style={styles.reference}>{order.reference}</Text>
        <View style={[styles.stageChip, { backgroundColor: chip.bg }]}>
          <Text style={[styles.stageChipText, { color: chip.fg }]}>{STAGE_LABELS[stage]}</Text>
        </View>
      </View>
      <Text style={styles.customer} numberOfLines={1}>
        {order.customer_name || 'Walk-in customer'}
      </Text>
      <View style={styles.metaRow}>
        <Text style={styles.meta}>{promisedLabel(order.promised_at)}</Text>
        {order.customer_phone ? <Text style={styles.meta}>· {order.customer_phone}</Text> : null}
      </View>
      <View style={styles.cardBottom}>
        <Text style={styles.total}>{formatMoney(order.total ?? 0)}</Text>
        <View style={styles.balanceRow}>
          <Text style={[styles.balance, Number(order.balance ?? 0) > 0 && styles.balanceOwed]}>
            {Number(order.balance ?? 0) > 0 ? `${formatMoney(order.balance ?? 0)} due` : 'Paid'}
          </Text>
          <ChevronRight size={17} color={colors.textMuted} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    backgroundColor: colors.green500,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.pill,
  },
  newButtonText: { ...text.caption, color: colors.surface, fontFamily: font.bodySemi },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: space[4],
    marginBottom: space[3],
    paddingVertical: space[3],
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  summaryItem: { flex: 1, alignItems: 'center', gap: 2 },
  summaryValue: { ...text.h3, fontVariant: ['tabular-nums'] },
  summaryLabel: { ...text.caption, textAlign: 'center' },
  summaryDivider: { width: 1, height: 30, backgroundColor: colors.border },
  searchWrap: { marginHorizontal: space[4], marginBottom: space[2], gap: space[1] },
  searchHint: { ...text.caption },
  searchField: {
    backgroundColor: colors.surface,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    height: 44,
    justifyContent: 'center',
  },
  searchInput: {
    paddingHorizontal: space[3],
    fontFamily: font.body,
    fontSize: 14,
    color: colors.text,
    height: 44,
  },
  chips: { paddingHorizontal: space[4], paddingVertical: space[2], gap: space[2] },
  chip: {
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.yellow500, borderColor: colors.yellow500 },
  chipText: { ...text.caption },
  chipTextOn: { color: colors.green900, fontFamily: font.bodySemi },
  list: { paddingHorizontal: space[4], paddingBottom: space[8], gap: space[3] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[1],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  pressed: { opacity: 0.9 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reference: { ...text.caption, color: colors.green700, fontFamily: font.bodySemi },
  stageChip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  stageChipText: { ...text.caption, fontSize: 11, fontFamily: font.bodySemi },
  customer: { ...text.h3 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  meta: { ...text.caption },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space[2],
  },
  total: { ...text.price, fontSize: 17 },
  balanceRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  balance: { ...text.caption, color: colors.green700 },
  balanceOwed: { color: colors.warning },
  center: { alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  emptyTitle: { ...text.h3 },
  emptyBody: { ...text.caption, textAlign: 'center', maxWidth: 300 },
  link: { ...text.bodyM, color: colors.green500 },
  readOnly: { ...text.caption, paddingBottom: space[2] },
  footer: { gap: space[2], marginTop: space[3] },
  footerLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    backgroundColor: colors.surface,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
  },
  footerLinkText: { ...text.bodyM, flex: 1, color: colors.text },
});
