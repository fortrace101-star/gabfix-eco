import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ClipboardCheck, MapPin } from 'lucide-react-native';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import {
  EmptyText,
  ErrorCard,
  HomeCard,
  LoadingCard,
  Row,
  SectionHead,
  homeStyles,
  type SectionProps,
} from '@/features/home/kit';
import { isOfflineError, pendingActionCount, queueAction } from '@/lib/action-queue';
import { formatDay, formatMoney, formatTime, formatWindow } from '@/lib/format';
import { isLocationSharingActive, startLocationSharing } from '@/lib/location-sharing';
import { ACTIVE_STATUSES, statusChip } from '@/lib/status';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, font, radius, space, text } from '@/theme';

type HomeJob = {
  id: string;
  reference: string;
  status: string;
  scheduled_start: string;
  scheduled_end: string;
  total_price: number | null;
  customer_name: string | null;
  addresses: { line1: string; area: string | null } | null;
  booking_items: { quantity: number; option_name?: string | null; services: { name: string } | null }[];
};

const startOfToday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

const isSameDay = (iso: string, day: Date) => {
  const date = new Date(iso);
  return (
    date.getFullYear() === day.getFullYear() &&
    date.getMonth() === day.getMonth() &&
    date.getDate() === day.getDate()
  );
};

const jobTitle = (job: HomeJob) =>
  job.booking_items
    .map((line) => line.option_name ?? line.services?.name)
    .filter(Boolean)
    .join(', ') || 'Service to confirm';

async function fetchMyJobs(profileId: string) {
  const { data, error } = await supabase
    .from('bookings')
    .select(
      'id, reference, status, scheduled_start, scheduled_end, total_price, customer_name, addresses(line1, area), booking_items(quantity, option_name, services(name)), job_assignments!inner(technician_id, crew_role)',
    )
    .eq('job_assignments.technician_id', profileId)
    .in('status', ACTIVE_STATUSES)
    .order('scheduled_start', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as HomeJob[];
}

function useMyJobs() {
  const { profile } = useAuth();
  return useQuery({
    queryKey: ['home', 'jobs', profile?.id],
    queryFn: () => fetchMyJobs(profile!.id),
    enabled: !!profile,
  });
}

/** The job that is running now, else the one on the way, else the soonest. */
function pickNext(jobs: HomeJob[]) {
  const priority = (status: string) =>
    status === 'in_progress' ? 0 : status === 'on_the_way' ? 1 : 2;
  return [...jobs].sort(
    (a, b) =>
      priority(a.status) - priority(b.status) ||
      new Date(a.scheduled_start).getTime() - new Date(b.scheduled_start).getTime(),
  )[0];
}

type StepAction = 'on_the_way' | 'start_job';

function nextStep(job: HomeJob): { label: string; action: StepAction | 'open' } {
  if (job.status === 'confirmed' || job.status === 'scheduled') {
    return { label: 'On the way', action: 'on_the_way' };
  }
  if (job.status === 'on_the_way') return { label: 'I have arrived, start work', action: 'start_job' };
  return { label: 'Open job', action: 'open' };
}

export function NextJobSection({ section }: SectionProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: jobs = [], isLoading, error, refetch } = useMyJobs();
  const nextJob = pickNext(jobs);

  const alerts = useQuery({
    queryKey: ['home', 'tech-alerts'],
    queryFn: async () => {
      const pending = await pendingActionCount();
      const needsSharing = jobs.some(
        (job) => job.status === 'on_the_way' || job.status === 'in_progress',
      );
      const sharingActive =
        Platform.OS !== 'web' && needsSharing ? await isLocationSharingActive() : true;
      return { pending, sharingOff: needsSharing && !sharingActive };
    },
    enabled: jobs.length > 0,
  });

  const step = useMutation({
    mutationFn: async ({ job, action }: { job: HomeJob; action: StepAction }) => {
      const { error: rpcError } = await supabase.rpc(
        action === 'on_the_way' ? 'set_booking_on_the_way' : 'start_job',
        { p_booking: job.id },
      );
      if (rpcError) throw new Error(rpcError.message);
      return action;
    },
    onSuccess: async (action, { job }) => {
      if (action === 'on_the_way') {
        await startLocationSharing(job.id);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['home'] }),
        queryClient.invalidateQueries({ queryKey: ['jobs'] }),
        queryClient.invalidateQueries({ queryKey: ['job', job.id] }),
      ]);
    },
    onError: async (mutationError, { job, action }) => {
      if (isOfflineError(mutationError.message)) {
        await queueAction({
          kind: 'rpc',
          name: action === 'on_the_way' ? 'set_booking_on_the_way' : 'start_job',
          params: { p_booking: job.id },
          label: `${action === 'on_the_way' ? 'On the way' : 'Start job'} · ${job.reference}`,
        });
        Alert.alert(
          'Saved on this device',
          'You are offline. The status change will sync automatically when the connection is back.',
        );
        await queryClient.invalidateQueries({ queryKey: ['home', 'tech-alerts'] });
        return;
      }
      Alert.alert('Could not update the job', mutationError.message);
    },
  });

  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;

  const alertRows: { title: string; subtitle?: string; onPress?: () => void }[] = [];
  if (alerts.data?.sharingOff && nextJob) {
    alertRows.push({
      title: 'Location sharing is off',
      subtitle: 'Your customer cannot see you',
      onPress: () => router.push(`/jobs/${nextJob.id}`),
    });
  }
  if ((alerts.data?.pending ?? 0) > 0) {
    alertRows.push({
      title: `${alerts.data?.pending} change${alerts.data?.pending === 1 ? '' : 's'} waiting to sync`,
      subtitle: 'They send when the connection is back',
    });
  }

  return (
    <>
      {alertRows.length ? (
        <HomeCard>
          {alertRows.map((row) => (
            <Row key={row.title} title={row.title} subtitle={row.subtitle} onPress={row.onPress} />
          ))}
        </HomeCard>
      ) : null}
      <SectionHead title={section.title} />
      {!nextJob ? (
        isLoading ? (
          <LoadingCard />
        ) : (
          <HomeCard>
            <Text style={homeStyles.cardTitle}>Nothing scheduled</Text>
            <Text style={homeStyles.caption}>
              When dispatch assigns you work it appears here. Pull down to refresh.
            </Text>
          </HomeCard>
        )
      ) : (
        <View style={styles.nextCard}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Current job ${nextJob.reference}. Open job`}
            onPress={() => router.push(`/jobs/${nextJob.id}`)}
            style={styles.nextTap}>
          <View style={styles.nextTop}>
            <View style={styles.nextBody}>
              <Text style={styles.kicker}>
                {nextJob.status === 'in_progress'
                  ? 'Working now'
                  : nextJob.status === 'on_the_way'
                    ? 'On the way'
                    : 'Next job'}
              </Text>
              <Text style={styles.nextTitle} numberOfLines={2}>
                {jobTitle(nextJob)}
              </Text>
              <Text style={styles.nextMeta} numberOfLines={1}>
                {formatDay(nextJob.scheduled_start)} ·{' '}
                {formatWindow(nextJob.scheduled_start, nextJob.scheduled_end)}
              </Text>
            </View>
            <View style={[styles.chip, { backgroundColor: statusChip(nextJob.status).bg }]}>
              <Text style={[styles.chipText, { color: statusChip(nextJob.status).fg }]}>
                {statusChip(nextJob.status).label}
              </Text>
            </View>
          </View>

          <View style={styles.metaRow}>
            <MapPin size={14} color={colors.textMuted} />
            <Text style={styles.nextMeta} numberOfLines={1}>
              {nextJob.addresses
                ? `${nextJob.addresses.line1}${nextJob.addresses.area ? `, ${nextJob.addresses.area}` : ''}`
                : 'Address to confirm'}
              {nextJob.customer_name ? ` · ${nextJob.customer_name}` : ''}
            </Text>
          </View>

          <Text style={styles.price}>{formatMoney(nextJob.total_price)}</Text>
          </Pressable>

          {(() => {
            const next = nextStep(nextJob);
            const loading = step.isPending && step.variables?.job.id === nextJob.id;
            return (
              <Button
                label={next.label}
                loading={loading}
                disabled={step.isPending}
                onPress={() => {
                  if (next.action === 'open') {
                    router.push(`/jobs/${nextJob.id}`);
                    return;
                  }
                  step.mutate({ job: nextJob, action: next.action });
                }}
              />
            );
          })()}
        </View>
      )}
    </>
  );
}

export function TodaySection({ section }: SectionProps) {
  const router = useRouter();
  const { data: jobs = [], isLoading, error, refetch } = useMyJobs();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;

  const today = startOfToday();
  const nextJob = pickNext(jobs);
  const timeline = jobs
    .filter((job) => isSameDay(job.scheduled_start, today) && job.id !== nextJob?.id)
    .sort((a, b) => new Date(a.scheduled_start).getTime() - new Date(b.scheduled_start).getTime());

  return (
    <>
      <SectionHead title={section.title} actionLabel="All jobs" onAction={() => router.push('/jobs')} />
      {isLoading ? (
        <LoadingCard />
      ) : timeline.length ? (
        <HomeCard>
          {timeline.map((job, index) => {
            const chip = statusChip(job.status);
            return (
              <Pressable
                key={job.id}
                accessibilityRole="button"
                accessibilityLabel={`${formatTime(job.scheduled_start)}, ${job.reference}, ${chip.label}`}
                onPress={() => router.push(`/jobs/${job.id}`)}
                style={[styles.jobRow, index > 0 && styles.rowDivider]}>
                <Text style={styles.time}>{formatTime(job.scheduled_start)}</Text>
                <View style={styles.rowBody}>
                  <Text style={homeStyles.rowTitle} numberOfLines={1}>
                    {jobTitle(job)}
                  </Text>
                  <View style={styles.metaRow}>
                    <MapPin size={13} color={colors.textMuted} />
                    <Text style={homeStyles.caption} numberOfLines={1}>
                      {job.addresses ? (job.addresses.area ?? job.addresses.line1) : 'Address to confirm'}
                      {job.customer_name ? ` · ${job.customer_name}` : ''}
                    </Text>
                  </View>
                </View>
                <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                  <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
                </View>
              </Pressable>
            );
          })}
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

export function InspectionsSection({ section }: SectionProps) {
  const router = useRouter();
  const { profile } = useAuth();
  const { data: count = 0 } = useQuery({
    queryKey: ['home', 'inspections', profile?.id],
    enabled: !!profile,
    queryFn: async () => {
      const { count: waiting, error } = await supabase
        .from('inspections')
        .select('id', { count: 'exact', head: true })
        .eq('inspector_id', profile!.id)
        .not('status', 'in', '(submitted,withdrawn)');
      if (error) throw new Error(error.message);
      return waiting ?? 0;
    },
  });

  if (!count) return null;
  return (
    <>
      <SectionHead title={section.title} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Inspection visits, ${count} waiting`}
        onPress={() => router.push('/inspections')}
        style={styles.inspectionRow}>
        <View style={styles.actionIcon}>
          <ClipboardCheck size={20} color={colors.green700} strokeWidth={2} />
        </View>
        <View style={styles.rowBody}>
          <Text style={homeStyles.cardTitle}>Inspection visits</Text>
          <Text style={homeStyles.caption}>{count} waiting for a report from you</Text>
        </View>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  nextCard: {
    backgroundColor: colors.yellow50,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[3],
    borderWidth: 1,
    borderColor: colors.yellow200,
  },
  nextTap: { gap: space[3] },
  nextTop: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
  nextBody: { flex: 1, gap: 2 },
  nextTitle: { ...text.h3 },
  nextMeta: { ...text.caption },
  kicker: { ...text.caption, color: colors.yellow800, textTransform: 'uppercase' },
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11 },
  price: { ...text.price },
  jobRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[3] },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  time: { ...text.bodyM, color: colors.green700, fontFamily: font.bodySemi, width: 52 },
  rowBody: { flex: 1, gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  inspectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
