import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Text } from 'react-native';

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
import { formatMoney, formatTime } from '@/lib/format';
import { ACTIVE_STATUSES } from '@/lib/status';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';

const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

async function fetchAdminDesk() {
  const dayStart = startOfToday().toISOString();
  const tomorrow = new Date(startOfToday());
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dayEnd = tomorrow.toISOString();

  const [todayBookings, openJobs, revenue, handovers, disputes, failedPayments, costs, invites, reactivation] =
    await Promise.all([
      supabase
        .from('bookings')
        .select('id, status')
        .gte('scheduled_start', dayStart)
        .lt('scheduled_start', dayEnd),
      supabase.from('bookings').select('id', { count: 'exact', head: true }).in('status', ACTIVE_STATUSES),
      supabase.from('payments').select('amount').eq('status', 'paid').gte('paid_at', dayStart),
      supabase.from('cash_handovers').select('id', { count: 'exact', head: true }).is('confirmed_at', null),
      supabase.from('cash_disputes').select('id', { count: 'exact', head: true }).eq('status', 'open'),
      supabase.from('payments').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
      supabase.from('job_costs').select('id', { count: 'exact', head: true }).eq('status', 'submitted'),
      supabase
        .from('staff_invites' as never)
        .select('id', { count: 'exact', head: true })
        .eq('revoked', false)
        .is('used_at', null)
        .gt('expires_at', new Date().toISOString()),
      supabase
        .from('reactivation_requests' as never)
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending'),
    ]);

  const firstError =
    todayBookings.error ??
    openJobs.error ??
    revenue.error ??
    handovers.error ??
    disputes.error ??
    failedPayments.error ??
    costs.error ??
    invites.error ??
    reactivation.error;
  if (firstError) throw new Error(firstError.message);

  return {
    today: (todayBookings.data ?? []) as { id: string; status: string }[],
    openJobs: openJobs.count ?? 0,
    revenueToday: (revenue.data ?? []).reduce((sum, row) => sum + Number(row.amount), 0),
    handoversWaiting: handovers.count ?? 0,
    openDisputes: disputes.count ?? 0,
    failedPayments: failedPayments.count ?? 0,
    costsSubmitted: costs.count ?? 0,
    pendingInvites: invites.count ?? 0,
    pendingReactivation: reactivation.count ?? 0,
  };
}

function useAdminDesk() {
  const { profile } = useAuth();
  return useQuery({
    queryKey: ['home', 'admin-desk', profile?.id],
    queryFn: fetchAdminDesk,
    enabled: !!profile,
  });
}

export function PulseSection({ section }: SectionProps) {
  const { data, error, refetch } = useAdminDesk();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  const count = (status: string) => data.today.filter((row) => row.status === status).length;
  return (
    <>
      <SectionHead title={section.title} />
      <StatRow>
        <Stat label="Takings today" value={formatMoney(data.revenueToday)} />
        <StatDivider />
        <Stat label="Open jobs" value={data.openJobs} />
        <StatDivider />
        <Stat label="In progress" value={count('in_progress')} />
        <StatDivider />
        <Stat label="Done today" value={count('completed')} />
      </StatRow>
      <HomeCard>
        <Text style={homeStyles.caption}>
          Today: {data.today.length} job{data.today.length === 1 ? '' : 's'} · {count('requested') + count('awaiting_confirmation')} awaiting · {count('scheduled') + count('confirmed')} scheduled
        </Text>
      </HomeCard>
    </>
  );
}

export function NeedsYouSection({ section }: SectionProps) {
  const router = useRouter();
  const { data, error, refetch } = useAdminDesk();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  const waiting =
    data.handoversWaiting + data.openDisputes + data.failedPayments + data.costsSubmitted;
  return (
    <>
      <SectionHead
        title={section.title}
        actionLabel={waiting ? 'Review all' : undefined}
        onAction={waiting ? () => router.push('/money') : undefined}
      />
      {waiting ? (
        <HomeCard>
          <Row
            title={`${data.costsSubmitted} cost${data.costsSubmitted === 1 ? '' : 's'} to approve`}
            subtitle="Submitted by technicians"
            onPress={() => router.push('/money')}
          />
          <Row
            title={`${data.handoversWaiting} cash handover${data.handoversWaiting === 1 ? '' : 's'} to confirm`}
            subtitle="Cash held by technicians"
            onPress={() => router.push('/money')}
          />
          <Row
            title={`${data.openDisputes} open cash dispute${data.openDisputes === 1 ? '' : 's'}`}
            subtitle="Cash counts that do not match"
            onPress={() => router.push('/money')}
          />
          <Row
            title={`${data.failedPayments} failed payment${data.failedPayments === 1 ? '' : 's'}`}
            subtitle="Payments the customer could not complete"
            onPress={() => router.push('/money')}
          />
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

type FeedRow = { id: string; title: string; body: string; created_at: string };

export function NewBookingsSection({ section }: SectionProps) {
  const router = useRouter();
  const { profile } = useAuth();
  const { data: rows = [], isLoading, error, refetch } = useQuery({
    queryKey: ['home', 'new-bookings', profile?.id],
    enabled: !!profile,
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from('notifications')
        .select('id, title, body, created_at')
        .eq('user_id', profile!.id)
        .is('read_at', null)
        .order('created_at', { ascending: false })
        .limit(5);
      if (queryError) throw new Error(queryError.message);
      return (data ?? []) as FeedRow[];
    },
  });

  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  return (
    <>
      <SectionHead
        title={section.title}
        actionLabel="All alerts"
        onAction={() => router.push('/notifications')}
      />
      {isLoading ? (
        <LoadingCard />
      ) : rows.length ? (
        <HomeCard>
          {rows.map((row) => (
            <Row
              key={row.id}
              title={row.title}
              subtitle={`${formatTime(row.created_at)} · ${row.body}`}
              onPress={() => router.push('/notifications')}
            />
          ))}
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

export function StaffSection({ section }: SectionProps) {
  const { data, error, refetch } = useAdminDesk();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  const waiting = data.pendingInvites + data.pendingReactivation;
  if (!waiting) return null;
  return (
    <>
      <SectionHead title={section.title} />
      <HomeCard>
        <Row
          title={`${data.pendingInvites} pending invite${data.pendingInvites === 1 ? '' : 's'}`}
          subtitle="Team members who have not signed up yet"
        />
        <Row
          title={`${data.pendingReactivation} reactivation request${data.pendingReactivation === 1 ? '' : 's'}`}
          subtitle="Deactivated accounts asking to return"
        />
      </HomeCard>
    </>
  );
}
