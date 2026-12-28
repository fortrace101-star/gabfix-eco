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
import { formatDay, formatTime, formatWindow } from '@/lib/format';
import { ACTIVE_STATUSES, statusChip } from '@/lib/status';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';

const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

type ActiveJobRow = {
  id: string;
  reference: string;
  status: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
  customer_name: string | null;
  addresses: { area: string | null } | null;
  booking_items: { quantity: number | null; option_name: string | null; services: { name: string } | null }[];
  job_assignments: { technician_id: string; status: string }[];
};

function serviceSummary(row: ActiveJobRow) {
  return row.booking_items
    .map((line) => line.option_name ?? line.services?.name)
    .filter(Boolean)
    .join(', ');
}

async function fetchManagerDesk() {
  const dayStart = startOfToday().toISOString();
  const tomorrow = new Date(startOfToday());
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dayEnd = tomorrow.toISOString();

  const [cancellations, quotes, inspections, todayJobs, activeJobs, handovers, disputes] =
    await Promise.all([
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
        .select(
          'id, reference, status, scheduled_start, scheduled_end, customer_name, addresses(area), booking_items(quantity, option_name, services(name)), job_assignments(technician_id, status)',
        )
        .in('status', ACTIVE_STATUSES),
      supabase.from('cash_handovers').select('id', { count: 'exact', head: true }).is('confirmed_at', null),
      supabase.from('cash_disputes').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    ]);

  const firstError =
    cancellations.error ??
    quotes.error ??
    inspections.error ??
    todayJobs.error ??
    activeJobs.error ??
    handovers.error ??
    disputes.error;
  if (firstError) throw new Error(firstError.message);

  const active = (activeJobs.data ?? []) as unknown as ActiveJobRow[];
  const now = Date.now();
  const unassignedJobs = active.filter(
    (row) => !row.job_assignments?.some((a) => a.status !== 'removed' && a.status !== 'declined'),
  );
  // Jobs past their end time that staff have not finished yet.
  const lateJobs = active.filter(
    (row) =>
      row.scheduled_end != null &&
      new Date(row.scheduled_end).getTime() < now &&
      ['confirmed', 'scheduled', 'on_the_way', 'in_progress'].includes(row.status),
  );

  return {
    cancellations: cancellations.count ?? 0,
    quotes: quotes.count ?? 0,
    inspections: inspections.count ?? 0,
    handoversWaiting: handovers.count ?? 0,
    openDisputes: disputes.count ?? 0,
    todayJobs: (todayJobs.data ?? []) as { id: string; status: string }[],
    unassignedJobs: unassignedJobs.map((row) => ({
      id: row.id,
      reference: row.reference,
      service: serviceSummary(row),
      when: row.scheduled_start
        ? `${formatDay(row.scheduled_start)} ${row.scheduled_end ? formatWindow(row.scheduled_start, row.scheduled_end) : formatTime(row.scheduled_start)}`
        : 'No time set',
      area: row.addresses?.area ?? null,
    })),
    lateJobs: lateJobs.map((row) => ({
      id: row.id,
      reference: row.reference,
      customer: row.customer_name ?? 'Customer',
      due: row.scheduled_end ? formatTime(row.scheduled_end) : '—',
      status: statusChip(row.status).label,
    })),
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

function ActionLabel({ label }: { label: string }) {
  return <Text style={homeStyles.link}>{label}</Text>;
}

export function DecisionsSection({ section }: SectionProps) {
  const router = useRouter();
  const { data, error, refetch } = useManagerDesk();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  const waiting = data.cancellations + data.quotes + data.inspections + data.handoversWaiting;
  const empty = !data.unassignedJobs.length && !data.lateJobs.length && !waiting;

  return (
    <>
      <SectionHead title={section.title} />
      {data.unassignedJobs.length ? (
        <HomeCard>
          {data.unassignedJobs.map((job) => (
            <Row
              key={job.id}
              title={`${job.reference} · ${job.service || 'Service'}`}
              subtitle={`${job.when}${job.area ? ` · ${job.area}` : ''} · No technician assigned`}
              onPress={() => router.push(`/dispatch?booking=${job.id}`)}
              right={<ActionLabel label="Assign" />}
            />
          ))}
        </HomeCard>
      ) : null}
      {data.lateJobs.length ? (
        <HomeCard>
          {data.lateJobs.map((job) => (
            <Row
              key={job.id}
              title={`${job.reference} · ${job.customer}`}
              subtitle={`Was due ${job.due} · ${job.status}`}
              onPress={() => router.push(`/jobs/${job.id}`)}
              right={<ActionLabel label="Open" />}
            />
          ))}
        </HomeCard>
      ) : null}
      {waiting ? (
        <HomeCard>
          {data.cancellations ? (
            <Row
              title={`${data.cancellations} cancellation request${data.cancellations === 1 ? '' : 's'}`}
              subtitle="Waiting for a decision"
              onPress={() => router.push('/approvals')}
              right={<ActionLabel label="Review" />}
            />
          ) : null}
          {data.quotes ? (
            <Row
              title={`${data.quotes} quote${data.quotes === 1 ? '' : 's'} to price or answer`}
              subtitle="Waiting for a price or a reply"
              onPress={() => router.push('/approvals')}
              right={<ActionLabel label="Review" />}
            />
          ) : null}
          {data.handoversWaiting ? (
            <Row
              title={`${data.handoversWaiting} cash handover${data.handoversWaiting === 1 ? '' : 's'} to approve`}
              subtitle="Waiting for approval"
              onPress={() => router.push('/cash')}
              right={<ActionLabel label="Review" />}
            />
          ) : null}
          {data.inspections ? (
            <Row
              title={`${data.inspections} inspection${data.inspections === 1 ? '' : 's'} waiting`}
              subtitle="Waiting to be completed"
              onPress={() => router.push('/inspections')}
              right={<ActionLabel label="Open" />}
            />
          ) : null}
        </HomeCard>
      ) : null}
      {empty ? <EmptyText>{section.emptyText}</EmptyText> : null}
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
      {!data.todayJobs.length ? <EmptyText>{section.emptyText}</EmptyText> : null}
    </>
  );
}

export function ExceptionsSection({ section }: SectionProps) {
  const router = useRouter();
  const { data, error, refetch } = useManagerDesk();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  return (
    <>
      <SectionHead title={section.title} />
      {data.openDisputes ? (
        <HomeCard>
          <Row
            title={`${data.openDisputes} open cash dispute${data.openDisputes === 1 ? '' : 's'}`}
            subtitle="Check the handover with the technician"
            onPress={() => router.push('/cash')}
            right={<ActionLabel label="Review" />}
          />
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}
