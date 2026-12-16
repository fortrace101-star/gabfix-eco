import { useQuery } from '@tanstack/react-query';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { CalendarDays, MapPin } from 'lucide-react-native';

import { Screen } from '@/components/ui/screen';
import { useAuth } from '@/store/auth';
import { supabase } from '@/lib/supabase';
import { formatDay, formatWindow } from '@/lib/format';
import { statusChip } from '@/lib/status';
import { colors, radius, space, text } from '@/theme';
import { RequireRole } from '@/components/require-role';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const SCHEDULE_STATUSES = [
  'scheduled',
  'on_the_way',
  'in_progress',
  'awaiting_confirmation',
  'confirmed',
] as const;

type Availability = {
  weekday: number;
  start_time: string;
  end_time: string;
};

type SkillCap = { skills: { name: string; max_daily_hours: number } | null };

type Assignment = {
  id: string;
  reference: string;
  status: string;
  scheduled_start: string;
  scheduled_end: string;
  customer_name: string | null;
  addresses: { line1: string; area: string | null } | null;
  job_assignments?: { crew_role: string; status: string; technician_id: string }[];
};

type ScheduleData = {
  availability: Availability[];
  overrides: { date: string; start_time: string | null; end_time: string | null; is_off: boolean }[];
  caps: { name: string; max_daily_hours: number }[];
  jobs: Assignment[];
};

/** Technician: own working pattern and only the jobs assigned to them. */
async function fetchTechnicianSchedule(profileId: string): Promise<ScheduleData> {
  const [availability, overrides, skills, assignments] = await Promise.all([
    supabase
      .from('technician_availability')
      .select('weekday, start_time, end_time')
      .eq('technician_id', profileId)
      .order('weekday'),
    supabase
      .from('technician_overrides')
      .select('date, start_time, end_time, is_off')
      .eq('technician_id', profileId)
      .gte('date', new Date().toISOString().slice(0, 10))
      .order('date'),
    supabase
      .from('technician_skills')
      .select('skills(name, max_daily_hours)')
      .eq('technician_id', profileId),
    supabase
      .from('bookings')
      .select(
        'id, reference, status, scheduled_start, scheduled_end, customer_name, addresses(line1, area), job_assignments!inner(technician_id, status)',
      )
      .eq('job_assignments.technician_id', profileId)
      .neq('job_assignments.status', 'removed')
      .in('status', SCHEDULE_STATUSES)
      .order('scheduled_start', { ascending: true }),
  ]);

  const firstError =
    availability.error ??
    overrides.error ??
    skills.error ??
    assignments.error;
  if (firstError) throw new Error(firstError.message);

  return {
    availability: (availability.data ?? []) as Availability[],
    overrides: (overrides.data ?? []) as ScheduleData['overrides'],
    caps: ((skills.data ?? []) as unknown as SkillCap[])
      .map((row) => row.skills)
      .filter((skill): skill is { name: string; max_daily_hours: number } => !!skill),
    jobs: (assignments.data ?? []) as unknown as Assignment[],
  };
}

/** Admin and manager: all jobs on the schedule and their statuses. */
async function fetchCompanySchedule(): Promise<ScheduleData> {
  const { data, error } = await supabase
    .from('bookings')
    .select(
      'id, reference, status, scheduled_start, scheduled_end, customer_name, addresses(line1, area), job_assignments(crew_role, status, technician_id)',
    )
    .in('status', SCHEDULE_STATUSES)
    .order('scheduled_start', { ascending: true });

  if (error) throw new Error(error.message);

  return {
    availability: [],
    overrides: [],
    caps: [],
    jobs: (data ?? []) as unknown as Assignment[],
  };
}

function ScheduleContent() {
  const { profile, role } = useAuth();
  const router = useRouter();
  // Technicians see only the jobs assigned to them; the desk sees every job.
  const isTechnician = role === 'technician';
  const { data, error, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['schedule', isTechnician ? 'own' : 'company', profile?.id],
    queryFn: () =>
      isTechnician ? fetchTechnicianSchedule(profile!.id) : fetchCompanySchedule(),
    enabled: !!profile && !!role,
    refetchOnWindowFocus: true,
  });

  const cap = data?.caps.length ? Math.min(...data.caps.map((s) => s.max_daily_hours)) : null;
  const jobs = data?.jobs ?? [];
  const upcoming = jobs.filter((job) => job.scheduled_start > new Date().toISOString());
  const nextJob = upcoming[0];

  const refreshControl = (
    <RefreshControl
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      tintColor={colors.green500}
      colors={[colors.green500]}
    />
  );

  return (
    <Screen
      title="Schedule"
      subtitle={isTechnician ? 'Your working pattern and next job' : 'All jobs and their statuses'}>
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
          <Text style={styles.caption}>Loading schedule…</Text>
        </View>
      ) : error ? (
        <ScrollView contentContainerStyle={styles.center} refreshControl={refreshControl}>
          <Text style={styles.caption}>Could not load your schedule.</Text>
          <Text style={styles.caption}>{error.message}</Text>
          <Pressable accessibilityRole="button" onPress={() => void refetch()} hitSlop={8}>
            <Text style={styles.retryLabel}>Pull down or tap to try again.</Text>
          </Pressable>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.content} refreshControl={refreshControl}>
          {isTechnician ? (
            <>
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Next job</Text>
                {nextJob ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${nextJob.reference}, ${nextJob.status}`}
                    onPress={() => router.push(`/jobs/${nextJob.id}` as Href)}
                    style={styles.nextCard}>
                    <View style={styles.nextTop}>
                      <View style={styles.nextBody}>
                        <View style={styles.nextMeta}>
                          <CalendarDays size={14} color={colors.textMuted} />
                          <Text style={styles.caption}>
                            {formatDay(nextJob.scheduled_start)} ·{' '}
                            {formatWindow(nextJob.scheduled_start, nextJob.scheduled_end)}
                          </Text>
                        </View>
                        <Text style={styles.nextTitle} numberOfLines={1}>
                          {nextJob.reference}
                        </Text>
                        <Text style={styles.caption}>{nextJob.customer_name ?? 'Customer'}</Text>
                        {nextJob.addresses && (
                          <View style={styles.nextMeta}>
                            <MapPin size={13} color={colors.textMuted} />
                            <Text style={styles.caption}>
                              {nextJob.addresses.area ?? nextJob.addresses.line1}
                            </Text>
                          </View>
                        )}
                      </View>
                      <View style={styles.nextChip}>
                        <Text style={styles.chipText}>{nextJob.status}</Text>
                      </View>
                    </View>
                    <View style={styles.nextActions}>
                      <Text style={styles.openLabel}>Open job</Text>
                      <CalendarDays size={16} color={colors.surface} />
                    </View>
                  </Pressable>
                ) : (
                  <Text style={styles.caption}>Nothing scheduled right now. Pull down to refresh.</Text>
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Weekly pattern</Text>
                {data?.availability.length ? (
                  data.availability.map((row) => (
                    <View key={row.weekday} style={styles.row}>
                      <Text style={styles.body}>{WEEKDAYS[row.weekday]}</Text>
                      <Text style={styles.time}>
                        {row.start_time.slice(0, 5)} – {row.end_time.slice(0, 5)}
                      </Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.caption}>No availability set. Ask dispatch to add it.</Text>
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Daily hours cap</Text>
                {cap != null ? (
                  <View style={styles.capRow}>
                    <Text style={styles.big}>{cap} h</Text>
                    <Text style={styles.caption}>per working day</Text>
                  </View>
                ) : (
                  <Text style={styles.caption}>Not set on your profile yet.</Text>
                )}
                <Text style={styles.caption}>
                  {data?.caps.length
                    ? data.caps.map((skill) => `${skill.name}: ${skill.max_daily_hours} h`).join(' · ')
                    : 'No trade assigned yet.'}
                </Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Upcoming overrides</Text>
                {data?.overrides.length ? (
                  data.overrides.map((row) => (
                    <View key={row.date} style={styles.row}>
                      <Text style={styles.body}>{row.date}</Text>
                      <Text style={styles.time}>
                        {row.is_off
                          ? 'Day off'
                          : `${row.start_time?.slice(0, 5) ?? '—'} – ${row.end_time?.slice(0, 5) ?? '—'}`}
                      </Text>
                    </View>
                  ))
                ) : (
                  <Text style={styles.caption}>None in the next weeks. Pull down to refresh.</Text>
                )}
              </View>
            </>
          ) : (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Jobs · {jobs.length}</Text>
              {jobs.length ? (
                jobs.map((job) => {
                  const chip = statusChip(job.status);
                  const crew = (job.job_assignments ?? []).filter(
                    (a) => a.status !== 'removed' && a.status !== 'declined',
                  ).length;
                  return (
                    <Pressable
                      key={job.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${job.reference}, ${chip.label}`}
                      onPress={() => router.push(`/jobs/${job.id}` as Href)}
                      style={({ pressed }) => [styles.jobRow, pressed && styles.pressed]}>
                      <View style={styles.jobTop}>
                        <Text style={styles.jobWhen}>
                          {formatDay(job.scheduled_start)} ·{' '}
                          {formatWindow(job.scheduled_start, job.scheduled_end)}
                        </Text>
                        <View style={[styles.statusChip, { backgroundColor: chip.bg }]}>
                          <Text style={[styles.statusChipText, { color: chip.fg }]}>{chip.label}</Text>
                        </View>
                      </View>
                      <Text style={styles.jobTitle} numberOfLines={1}>
                        {job.reference}
                      </Text>
                      <Text style={styles.caption} numberOfLines={1}>
                        {job.customer_name ?? 'Customer'}
                        {job.addresses ? ` · ${job.addresses.area ?? job.addresses.line1}` : ''}
                        {` · ${crew} assigned`}
                      </Text>
                    </Pressable>
                  );
                })
              ) : (
                <Text style={styles.caption}>No jobs scheduled right now. Pull down to refresh.</Text>
              )}
            </View>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

export default function ScheduleScreen() {
  return (
    <RequireRole roles={['technician', 'manager', 'admin']}>
      <ScheduleContent />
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
  },
  sectionTitle: { ...text.caption, textTransform: 'uppercase', color: colors.textMuted },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space[2] },
  body: { ...text.body },
  time: { ...text.bodyM, color: colors.green700 },
  caption: { ...text.caption },
  big: { ...text.h1 },
  capRow: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  nextCard: {
    backgroundColor: colors.yellow50,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[3],
    borderWidth: 1,
    borderColor: colors.yellow200,
  },
  nextTop: { gap: space[2] },
  nextBody: { gap: space[1] },
  nextMeta: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  nextTitle: { ...text.h3 },
  nextChip: {
    alignSelf: 'flex-start',
    backgroundColor: colors.green50,
    borderRadius: radius.pill,
    paddingHorizontal: space[2],
    paddingVertical: 2,
  },
  chipText: { ...text.caption, color: colors.green700 },
  nextActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  openLabel: { ...text.bodyM, color: colors.green700 },
  retryLabel: { ...text.bodyM, color: colors.green700 },
  pressed: { opacity: 0.8 },
  jobRow: {
    paddingVertical: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: space[1],
  },
  jobTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
  },
  jobWhen: { ...text.bodyM, flexShrink: 1 },
  jobTitle: { ...text.h3 },
  statusChip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  statusChipText: { ...text.caption },
});
