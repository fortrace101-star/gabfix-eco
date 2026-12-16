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
import { ACTIVE_STATUSES } from '@/lib/status';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';

const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

async function fetchManagerDesk() {
  const dayStart = startOfToday().toISOString();
  const tomorrow = new Date(startOfToday());
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dayEnd = tomorrow.toISOString();

  const [pendingBookings, cancellations, quotes, inspections, todayJobs, activeJobs, handovers, disputes] =
    await Promise.all([
      supabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .in('status', ['requested', 'awaiting_confirmation']),
      supabase
        .from('cancellation_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending'),
      supabase.from('quotes').select('id', { count: 'exact', head: true }).eq('status', 'requested'),
      supabase
        .from('inspections')
        .select('id', { count: 'exact', head: true })
        .not('status', 'in', '(submitted,withdrawn)'),
      supabase
        .from('bookings')
        .select('id, status, job_assignments(technician_id, status)')
        .gte('scheduled_start', dayStart)
        .lt('scheduled_start', dayEnd),
      supabase
        .from('bookings')
        .select('id, job_assignments(technician_id, status)')
        .in('status', ACTIVE_STATUSES),
      supabase.from('cash_handovers').select('id', { count: 'exact', head: true }).is('confirmed_at', null),
      supabase.from('cash_disputes').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    ]);

  const firstError =
    pendingBookings.error ??
    cancellations.error ??
    quotes.error ??
    inspections.error ??
    todayJobs.error ??
    activeJobs.error ??
    handovers.error ??
    disputes.error;
  if (firstError) throw new Error(firstError.message);

  const unassigned = ((activeJobs.data ?? []) as unknown as { job_assignments: { status: string }[] }[]).filter(
    (row) => !row.job_assignments?.some((a) => a.status !== 'removed' && a.status !== 'declined'),
  ).length;

  return {
    awaitingConfirmation: pendingBookings.count ?? 0,
    cancellations: cancellations.count ?? 0,
    quotes: quotes.count ?? 0,
    inspections: inspections.count ?? 0,
    todayJobs: (todayJobs.data ?? []) as { id: string; status: string }[],
    unassigned,
    handoversWaiting: handovers.count ?? 0,
    openDisputes: disputes.count ?? 0,
  };
}

function useManagerDesk() {
  const { profile } = useAuth();
  return useQuery({
    queryKey: ['home', 'manager-desk', profile?.id],
    queryFn: fetchManagerDesk,
    enabled: !!profile,
  });
}

export function DecisionsSection({ section }: SectionProps) {
  const router = useRouter();
  const { data, error, refetch } = useManagerDesk();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  const decisions = data.awaitingConfirmation + data.cancellations + data.quotes + data.inspections;
  return (
    <>
      <SectionHead title={section.title} />
      {decisions ? (
        <HomeCard>
          <Row
            title={`${data.awaitingConfirmation} booking${data.awaitingConfirmation === 1 ? '' : 's'} awaiting confirmation`}
            subtitle="Phone-check the customer, then confirm or decline"
            onPress={() => router.push('/jobs')}
          />
          <Row
            title={`${data.cancellations} cancellation request${data.cancellations === 1 ? '' : 's'}`}
            onPress={() => router.push('/jobs')}
          />
          <Row title={`${data.quotes} quote${data.quotes === 1 ? '' : 's'} awaiting decision`} />
          <Row
            title={`${data.inspections} inspection${data.inspections === 1 ? '' : 's'} waiting`}
            onPress={() => router.push('/inspections')}
          />
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

export function TeamSection({ section }: SectionProps) {
  const router = useRouter();
  const { data, error, refetch } = useManagerDesk();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  const count = (...statuses: string[]) =>
    data.todayJobs.filter((job) => statuses.includes(job.status)).length;

  return (
    <>
      <SectionHead title={section.title} actionLabel="Schedule" onAction={() => router.push('/schedule')} />
      <StatRow>
        <Stat label="Assigned" value={count('scheduled', 'confirmed')} />
        <StatDivider />
        <Stat label="On the way" value={count('on_the_way')} />
        <StatDivider />
        <Stat label="In progress" value={count('in_progress')} />
        <StatDivider />
        <Stat label="Done" value={count('completed')} />
      </StatRow>
      {data.unassigned ? (
        <HomeCard>
          <Row
            title={`${data.unassigned} active job${data.unassigned === 1 ? '' : 's'} need a cleaner`}
            subtitle="Unassigned jobs stand out on the schedule"
            onPress={() => router.push('/schedule')}
          />
        </HomeCard>
      ) : null}
      {!data.todayJobs.length && !data.unassigned ? <EmptyText>{section.emptyText}</EmptyText> : null}
    </>
  );
}

export function ExceptionsSection({ section }: SectionProps) {
  const router = useRouter();
  const { data, error, refetch } = useManagerDesk();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  const total = data.handoversWaiting + data.openDisputes;
  return (
    <>
      <SectionHead title={section.title} />
      {total ? (
        <HomeCard>
          <Row
            title={`${data.handoversWaiting} cash handover${data.handoversWaiting === 1 ? '' : 's'} awaiting approval`}
            onPress={() => router.push('/cash')}
          />
          <Row
            title={`${data.openDisputes} open cash dispute${data.openDisputes === 1 ? '' : 's'}`}
            onPress={() => router.push('/cash')}
          />
          <Text style={homeStyles.caption}>Review these before the day closes.</Text>
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}
