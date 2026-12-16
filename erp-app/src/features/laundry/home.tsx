import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import {
  EmptyText,
  ErrorCard,
  HomeCard,
  LoadingCard,
  Row,
  SectionHead,
  Stat,
  StatDivider,
  StatRow,
  homeStyles,
  type SectionProps,
} from '@/features/home/kit';
import { formatMoney } from '@/lib/format';
import {
  fetchLaundryOrders,
  fetchMachines,
  fetchShopTakings,
  LAUNDRY_STAGES,
  promisedLabel,
  STAGE_LABELS,
} from '@/lib/laundry';
import { colors } from '@/theme';

const isToday = (iso: string | null) => {
  if (!iso) return false;
  const date = new Date(iso);
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
};

function useLaundryOrders() {
  return useQuery({ queryKey: ['laundry', 'orders'], queryFn: fetchLaundryOrders });
}

export function OrdersSection({ section }: SectionProps) {
  const router = useRouter();
  const { data: orders = [], error, refetch } = useLaundryOrders();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;

  const count = (stage: string) => orders.filter((order) => order.status === stage).length;
  return (
    <>
      <SectionHead title={section.title} actionLabel="New order" onAction={() => router.push('/laundry/new' as never)} />
      {orders.length ? (
        <View style={homeStyles.chipRow}>
          {LAUNDRY_STAGES.map((stage) => (
            <Pressable
              key={stage}
              accessibilityRole="button"
              accessibilityLabel={`${STAGE_LABELS[stage]}, ${count(stage)} orders`}
              onPress={() => router.push('/laundry' as never)}
              style={homeStyles.chip}>
              <Text style={homeStyles.chipLabel}>{STAGE_LABELS[stage]}</Text>
              <Text style={homeStyles.chipCount}>{count(stage)}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

export function DueTodaySection({ section }: SectionProps) {
  const router = useRouter();
  const { data: orders = [], error, refetch } = useLaundryOrders();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;

  const due = orders.filter((order) => order.status !== 'delivered' && isToday(order.promised_at));
  return (
    <>
      <SectionHead title={section.title} actionLabel="Orders" onAction={() => router.push('/laundry' as never)} />
      {due.length ? (
        <HomeCard>
          {due.map((order) => (
            <Row
              key={order.id}
              title={order.reference}
              subtitle={`${STAGE_LABELS[order.status as keyof typeof STAGE_LABELS] ?? order.status} · ${promisedLabel(order.promised_at)}`}
              onPress={() => router.push(`/laundry/${order.id}` as never)}
            />
          ))}
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

export function ShopSection({ section }: SectionProps) {
  const router = useRouter();
  const { data: takings, error: takingsError, refetch: refetchTakings } = useQuery({
    queryKey: ['laundry', 'takings'],
    queryFn: fetchShopTakings,
  });
  const { data: machines = [], error: machinesError, refetch: refetchMachines } = useQuery({
    queryKey: ['laundry', 'machines'],
    queryFn: fetchMachines,
  });
  if (takingsError ?? machinesError) {
    return (
      <ErrorCard
        message={(takingsError ?? machinesError)!.message}
        onRetry={() => {
          void refetchTakings();
          void refetchMachines();
        }}
      />
    );
  }
  if (!takings) return <LoadingCard />;

  const inUse = machines.filter((machine) => machine.status === 'in_use').length;
  return (
    <>
      <SectionHead title={section.title} actionLabel="Machines" onAction={() => router.push('/laundry/machines' as never)} />
      <StatRow>
        <Stat label="Takings today" value={formatMoney(takings.total)} />
        <StatDivider />
        <Stat label="Payments" value={takings.count} />
        <StatDivider />
        <Stat label="Machines in use" value={inUse} />
      </StatRow>
      <HomeCard>
        <Text style={homeStyles.caption}>
          Shop cash and machines are also in the Laundry tab.
        </Text>
        <Pressable accessibilityRole="button" onPress={() => router.push('/laundry' as never)} hitSlop={8}>
          <Text style={[homeStyles.link, { color: colors.green500 }]}>Open laundry</Text>
        </Pressable>
      </HomeCard>
    </>
  );
}
