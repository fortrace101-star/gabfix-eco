import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ACTIVE_STATUSES, statusChip } from '@/lib/status';
import { supabase } from '@/lib/supabase';
import { formatTime } from '@/lib/format';
import { useAuth } from '@/store/auth';
import { colors, font, radius, space, text } from '@/theme';

const HOUR_HEIGHT = 52;
const COLUMN_WIDTH = 132;
const GUTTER_WIDTH = 48;
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type CalendarEntry = {
  id: string;
  reference: string;
  customer_name: string | null;
  status: string;
  scheduled_start: string;
  scheduled_end: string | null;
};

// Everything active plus completed jobs, so the week shows the whole picture;
// cancelled bookings are left off the calendar.
const CALENDAR_STATUSES = [...ACTIVE_STATUSES, 'completed'] as const;

function startOfWeek(date: Date) {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const shift = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - shift);
  return day;
}

function addDays(date: Date, days: number) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function minutesOfDay(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}

async function fetchWeek(start: Date, technicianId: string | null): Promise<CalendarEntry[]> {
  const from = start.toISOString();
  const to = addDays(start, 7).toISOString();
  const select = technicianId
    ? 'id, reference, customer_name, status, scheduled_start, scheduled_end, job_assignments!inner(technician_id, status)'
    : 'id, reference, customer_name, status, scheduled_start, scheduled_end';
  let query = supabase
    .from('bookings')
    .select(select)
    .in('status', CALENDAR_STATUSES)
    .gte('scheduled_start', from)
    .lt('scheduled_start', to);
  if (technicianId) {
    query = query.eq('job_assignments.technician_id', technicianId).neq('job_assignments.status', 'removed');
  }
  const { data, error } = await query.order('scheduled_start', { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as CalendarEntry[];
}

export function WeekCalendar() {
  const router = useRouter();
  const { profile, role } = useAuth();
  const technicianId = role === 'technician' && profile ? profile.id : null;
  const [weekOffset, setWeekOffset] = useState(0);
  const weekStart = useMemo(() => addDays(startOfWeek(new Date()), weekOffset * 7), [weekOffset]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const todayKey = new Date().toDateString();

  const { data, error, isLoading } = useQuery({
    queryKey: ['jobs', 'week', weekStart.toISOString(), technicianId],
    queryFn: () => fetchWeek(weekStart, technicianId),
    refetchOnWindowFocus: true,
  });

  const entries = useMemo(() => data ?? [], [data]);

  // One legend entry per status shown this week.
  const legend = useMemo(() => {
    const seen = new Set<string>();
    for (const entry of entries) seen.add(entry.status);
    return Array.from(seen).map((status) => ({ status, ...statusChip(status) }));
  }, [entries]);

  // The grid grows to cover the earliest and latest booked hours, but stays at 07:00–19:00
  // when the week is empty so the layout does not jump between weeks.
  const { fromMinute, toMinute } = useMemo(() => {
    if (!entries.length) return { fromMinute: 7 * 60, toMinute: 19 * 60 };
    let earliest = 24 * 60;
    let latest = 0;
    for (const entry of entries) {
      const start = minutesOfDay(new Date(entry.scheduled_start));
      const end = entry.scheduled_end ? minutesOfDay(new Date(entry.scheduled_end)) : start + 60;
      earliest = Math.min(earliest, start);
      latest = Math.max(latest, end > start ? end : start + 60);
    }
    return {
      fromMinute: Math.max(0, Math.floor(earliest / 60) * 60),
      toMinute: Math.min(24 * 60, Math.ceil(latest / 60) * 60),
    };
  }, [entries]);

  const gridHeight = ((toMinute - fromMinute) / 60) * HOUR_HEIGHT;
  const hours = Array.from({ length: Math.round((toMinute - fromMinute) / 60) }, (_, i) => fromMinute / 60 + i);

  const rangeLabel =
    weekStart.getMonth() === addDays(weekStart, 6).getMonth()
      ? `${weekStart.getDate()} – ${addDays(weekStart, 6).getDate()} ${MONTHS[weekStart.getMonth()]}`
      : `${weekStart.getDate()} ${MONTHS[weekStart.getMonth()]} – ${addDays(weekStart, 6).getDate()} ${MONTHS[addDays(weekStart, 6).getMonth()]}`;

  return (
    <View style={styles.wrapper}>
      <View style={styles.toolbar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous week"
          onPress={() => setWeekOffset((value) => value - 1)}
          style={styles.navButton}>
          <ChevronLeft size={18} color={colors.green700} />
        </Pressable>
        <View style={styles.toolbarLabel}>
          <Text style={styles.rangeText}>{rangeLabel}</Text>
          <Text style={styles.caption}>
            {weekOffset === 0
              ? 'This week'
              : weekOffset === 1
                ? 'Next week'
                : weekOffset === -1
                  ? 'Last week'
                  : `Week ${weekOffset > 0 ? '+' : ''}${weekOffset}`}
            {entries.length ? ` · ${entries.length} ${entries.length === 1 ? 'job' : 'jobs'}` : ''}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next week"
          onPress={() => setWeekOffset((value) => value + 1)}
          style={styles.navButton}>
          <ChevronRight size={18} color={colors.green700} />
        </Pressable>
        {weekOffset !== 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to this week"
            onPress={() => setWeekOffset(0)}
            style={styles.todayButton}>
            <Text style={styles.todayText}>Today</Text>
          </Pressable>
        )}
      </View>

      {isLoading ? (
        <View style={styles.state}>
          <ActivityIndicator color={colors.green500} />
          <Text style={styles.caption}>Loading the week…</Text>
        </View>
      ) : error ? (
        <View style={styles.state}>
          <Text style={styles.stateTitle}>Could not load the week</Text>
          <Text style={styles.caption}>{error.message}</Text>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroller}>
          <View>
            <View style={styles.headerRow}>
              <View style={styles.gutter} />
              {days.map((day, index) => {
                const isToday = day.toDateString() === todayKey;
                return (
                  <View key={index} style={[styles.headerCell, isToday && styles.headerCellOn]}>
                    <Text style={[styles.headerDay, isToday && styles.headerTextOn]}>
                      {DAY_NAMES[index]}
                    </Text>
                    <Text style={[styles.headerDate, isToday && styles.headerTextOn]}>
                      {day.getDate()} {MONTHS[day.getMonth()]}
                    </Text>
                  </View>
                );
              })}
            </View>

            <View style={styles.bodyRow}>
              <View style={[styles.gutter, { height: gridHeight }]}>
                {hours.map((hour) => (
                  <Text key={hour} style={[styles.hourLabel, { top: (hour - fromMinute / 60) * HOUR_HEIGHT - 7 }]}>
                    {String(hour).padStart(2, '0')}:00
                  </Text>
                ))}
              </View>

              {days.map((day, index) => {
                const isToday = day.toDateString() === todayKey;
                const dayEntries = entries.filter(
                  (entry) => new Date(entry.scheduled_start).toDateString() === day.toDateString(),
                );
                return (
                  <View
                    key={index}
                    style={[styles.column, { height: gridHeight }, isToday && styles.columnOn]}>
                    {hours.map((hour) => (
                      <View
                        key={hour}
                        style={[styles.gridLine, { top: (hour - fromMinute / 60) * HOUR_HEIGHT }]}
                      />
                    ))}

                    {dayEntries.map((entry) => {
                      const start = new Date(entry.scheduled_start);
                      const end = entry.scheduled_end ? new Date(entry.scheduled_end) : null;
                      const startMinute = Math.max(minutesOfDay(start), fromMinute);
                      let endMinute = end ? minutesOfDay(end) : startMinute + 60;
                      if (!end || endMinute <= startMinute) endMinute = Math.min(startMinute + 60, toMinute);
                      const top = ((startMinute - fromMinute) / 60) * HOUR_HEIGHT;
                      const height = Math.max(30, ((Math.min(endMinute, toMinute) - startMinute) / 60) * HOUR_HEIGHT);
                      const chip = statusChip(entry.status);

                      return (
                        <Pressable
                          key={entry.id}
                          accessibilityRole="button"
                          accessibilityLabel={`${entry.reference}, ${chip.label}, ${formatTime(entry.scheduled_start)}`}
                          onPress={() => router.push(`/jobs/${entry.id}`)}
                          style={[
                            styles.block,
                            {
                              top,
                              height,
                              backgroundColor: chip.bg,
                              borderColor: chip.fg,
                            },
                          ]}>
                          <Text style={[styles.blockTime, { color: chip.fg }]}>
                            {formatTime(entry.scheduled_start)}
                          </Text>
                          <Text style={styles.blockTitle} numberOfLines={height > 48 ? 2 : 1}>
                            {entry.customer_name ?? entry.reference}
                          </Text>
                          {height > 62 && (
                            <Text style={[styles.blockRef, { color: chip.fg }]} numberOfLines={1}>
                              {height > 76 ? `${entry.reference} · ${chip.label}` : entry.reference}
                            </Text>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                );
              })}
            </View>
          </View>
        </ScrollView>
      )}

      {!isLoading && !error && entries.length > 0 && (
        <View style={styles.legend}>
          {legend.map((item) => (
            <View key={item.status} style={styles.legendItem}>
              <View style={[styles.legendSwatch, { backgroundColor: item.bg, borderColor: item.fg }]} />
              <Text style={styles.caption}>{item.label}</Text>
            </View>
          ))}
        </View>
      )}

      {!isLoading && !error && entries.length === 0 && (
        <Text style={[styles.caption, styles.emptyNote]}>
          No bookings in this week. Use the arrows to change week.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[4],
    paddingBottom: space[3],
  },
  toolbarLabel: { flex: 1 },
  rangeText: { ...text.h3, fontSize: 15 },
  caption: { ...text.caption },
  navButton: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  todayButton: {
    minHeight: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.green50,
  },
  todayText: { ...text.caption, color: colors.green700, fontFamily: font.bodySemi },
  state: { padding: space[6], alignItems: 'center', gap: space[2] },
  stateTitle: { ...text.h3 },
  scroller: { paddingRight: space[4] },
  headerRow: { flexDirection: 'row' },
  gutter: { width: GUTTER_WIDTH },
  headerCell: {
    width: COLUMN_WIDTH,
    paddingVertical: space[2],
    alignItems: 'center',
    gap: 2,
    borderTopLeftRadius: radius.tile,
    borderTopRightRadius: radius.tile,
  },
  headerCellOn: { backgroundColor: colors.green50 },
  headerDay: { ...text.caption, fontFamily: font.bodySemi, color: colors.text },
  headerDate: { ...text.caption, fontSize: 11 },
  headerTextOn: { color: colors.green700 },
  bodyRow: { flexDirection: 'row' },
  hourLabel: {
    position: 'absolute',
    right: space[2],
    ...text.caption,
    fontSize: 10,
  },
  column: {
    width: COLUMN_WIDTH,
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
  },
  columnOn: { backgroundColor: colors.green50 + '66' },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.border,
  },
  block: {
    position: 'absolute',
    left: 4,
    right: 4,
    borderRadius: radius.tile,
    borderWidth: 1,
    paddingHorizontal: space[1],
    paddingVertical: 3,
    overflow: 'hidden',
  },
  blockTime: { ...text.caption, fontSize: 10, color: colors.green700, fontFamily: font.bodySemi },
  blockTitle: { ...text.caption, fontSize: 11, color: colors.text, fontFamily: font.bodySemi },
  blockRef: { ...text.caption, fontSize: 10 },
  emptyNote: { paddingHorizontal: space[4], paddingTop: space[3] },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingTop: space[3],
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  legendSwatch: {
    width: 12,
    height: 12,
    borderRadius: 4,
    borderWidth: 1,
  },
});
