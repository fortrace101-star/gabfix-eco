import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ClipboardCheck, MapPin, Navigation } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  EmptyText,
  ErrorCard,
  HomeCard,
  LoadingCard,
  SectionHead,
  Stat,
  StatDivider,
  StatRow,
  homeStyles,
  type SectionProps,
} from '@/features/home/kit';
import { formatDay, formatMoney, formatWindow } from '@/lib/format';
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
  booking_items: { quantity: number; services: { name: string } | null }[];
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
  job.booking_items.map((line) => line.services?.name).filter(Boolean).join(', ') || 'Service to confirm';

async function fetchMyJobs(profileId: string) {
  const { data, error } = await supabase
    .from('bookings')
    .select(
      'id, reference, status, scheduled_start, scheduled_end, total_price, customer_name, addresses(line1, area), booking_items(quantity, services(name)), job_assignments!inner(technician_id, crew_role)',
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

export function NextJobSection({ section }: SectionProps) {
  const router = useRouter();
  const { data: jobs = [], isLoading, error, refetch } = useMyJobs();
  const nextJob = pickNext(jobs);

  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;

  if (!nextJob) {
    return (
      <>
        <SectionHead title={section.title} />
        {isLoading ? (
          <LoadingCard />
        ) : (
          <HomeCard>
            <Text style={homeStyles.cardTitle}>Nothing scheduled</Text>
            <Text style={homeStyles.caption}>
              When dispatch assigns you work it appears here. Pull down to refresh.
            </Text>
          </HomeCard>
        )}
      </>
    );
  }

  const chip = statusChip(nextJob.status);
  return (
    <>
      <SectionHead title={section.title} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Next job ${nextJob.reference}. Open job`}
        onPress={() => router.push(`/jobs/${nextJob.id}`)}
        style={styles.nextCard}>
        <View style={styles.nextTop}>
          <View style={styles.nextBody}>
            <Text style={styles.kicker}>
              {nextJob.status === 'in_progress'
                ? 'In progress'
                : nextJob.status === 'on_the_way'
                  ? 'On the way'
                  : 'Next job'}
            </Text>
            <Text style={styles.nextTitle} numberOfLines={1}>
              {jobTitle(nextJob)}
            </Text>
            <Text style={styles.nextMeta} numberOfLines={1}>
              {formatDay(nextJob.scheduled_start)} ·{' '}
              {formatWindow(nextJob.scheduled_start, nextJob.scheduled_end)}
            </Text>
          </View>
          <View style={[styles.chip, { backgroundColor: chip.bg }]}>
            <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
          </View>
        </View>
        <View style={styles.nextActions}>
          <View style={styles.trackButton}>
            <Navigation size={14} color={colors.surface} strokeWidth={2.2} />
            <Text style={styles.trackText}>Open job</Text>
          </View>
          <Text style={homeStyles.link}>{formatMoney(nextJob.total_price)}</Text>
        </View>
      </Pressable>
    </>
  );
}

export function TodaySection({ section }: SectionProps) {
  const router = useRouter();
  const { data: jobs = [], error, refetch } = useMyJobs();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;

  const today = startOfToday();
  const todayJobs = jobs.filter((job) => isSameDay(job.scheduled_start, today));
  const running = jobs.filter((job) => job.status === 'in_progress').length;
  const done = todayJobs.filter((job) => job.status === 'completed').length;

  return (
    <>
      <SectionHead title={section.title} actionLabel="All jobs" onAction={() => router.push('/jobs')} />
      <StatRow>
        <Stat label="Today" value={todayJobs.length} />
        <StatDivider />
        <Stat label="In progress" value={running} />
        <StatDivider />
        <Stat label="Done today" value={done} />
      </StatRow>
      {todayJobs.length ? (
        <HomeCard>
          {todayJobs.map((job, index) => (
            <Pressable
              key={job.id}
              accessibilityRole="button"
              accessibilityLabel={`${job.reference}, ${statusChip(job.status).label}`}
              onPress={() => router.push(`/jobs/${job.id}`)}
              style={[styles.jobRow, index > 0 && styles.rowDivider]}>
              <View style={styles.rowBody}>
                <Text style={homeStyles.rowTitle} numberOfLines={1}>
                  {jobTitle(job)}
                </Text>
                <View style={styles.metaRow}>
                  <MapPin size={13} color={colors.textMuted} />
                  <Text style={homeStyles.caption} numberOfLines={1}>
                    {formatWindow(job.scheduled_start, job.scheduled_end)}
                    {job.addresses ? ` · ${job.addresses.area ?? job.addresses.line1}` : ''}
                  </Text>
                </View>
              </View>
            </Pressable>
          ))}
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
  nextTop: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
  nextBody: { flex: 1, gap: 2 },
  nextTitle: { ...text.h3 },
  nextMeta: { ...text.caption },
  kicker: { ...text.caption, color: colors.yellow800, textTransform: 'uppercase' },
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11 },
  nextActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  trackButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    backgroundColor: colors.green500,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
  },
  trackText: { ...text.caption, color: colors.surface, fontFamily: font.bodySemi },
  jobRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[3] },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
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
