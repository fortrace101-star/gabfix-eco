import { router, useLocalSearchParams } from 'expo-router';
import { CalendarX2, ChevronLeft, ChevronRight, Clock, Info, Repeat, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { DateStrip, toISODate } from '@/components/booking/date-strip';
import { SlotChips, slotLabel } from '@/components/booking/slot-chips';
import { StepperHeader } from '@/components/booking/stepper-header';
import { SummaryBar } from '@/components/booking/summary-bar';
import { SummarySheet } from '@/components/booking/summary-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { RetryHint } from '@/components/ui/retry-hint';
import { Skeleton } from '@/components/ui/skeleton';
import { TopBar } from '@/components/ui/top-bar';

import { useAvailability } from '@/hooks/use-availability';
import { useService } from '@/hooks/use-service';
import { getAvailability } from '@/lib/api/availability';
import { price, servicePricing, type BookingFrequency } from '@/lib/pricing';
import { activeServiceItems } from '@/config/services';
import { schemaForScope } from '@/lib/booking-scope';
import { hasItemSelector } from '@/lib/booking-rules';
import { isPickupService } from '@/lib/booking-stages';
import { useDraftExit, useDraftGuard } from '@/lib/use-draft-exit';
import {
  getBookingDraft,
  patchDraft,
  startDraft,
  useBookingDraft,
} from '@/store/booking';
import { colors, font, radius, space, text } from '@/theme';

const daysAhead = 30;

const parseISODate = (iso: string): Date => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const buildDays = (): Date[] => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  return Array.from({ length: daysAhead }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
};

const sameDay = (iso: string, date: Date): boolean => iso === toISODate(date);

/** Today while a start time later than now is left, otherwise tomorrow. */
const defaultDateISO = (): string => {
  const now = new Date();
  const date = new Date(now);
  if (now.getHours() * 60 + now.getMinutes() >= 23 * 60) date.setDate(date.getDate() + 1);
  return toISODate(date);
};

const monthLabel = (date: Date): string =>
  date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

const repeatSummary = (
  frequency: BookingFrequency,
  dateISO: string,
  startTime: string,
): string | null => {
  if (frequency === 'once') return null;

  const date = parseISODate(dateISO);
  const start = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const time = slotLabel(startTime);
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'long' });

  switch (frequency) {
    case 'weekly':
      return `Every ${weekday} at ${time} · starting ${start}`;
    case 'severalPerWeek':
      return `2–3 visits a week at ${time} · starting ${start}`;
    case 'monthly':
      return `Monthly on day ${date.getDate()} at ${time} · starting ${start}`;
    case 'onceWeekly':
      return `Once a week at ${time} · starting ${start}`;
    case 'twiceWeekly':
      return `Twice a week at ${time} · starting ${start}`;
    case 'threeTimesWeekly':
      return `Three times a week at ${time} · starting ${start}`;
    default:
      return `Repeats at ${time} · starting ${start}`;
  }
};

/**
 * P10 Schedule. Date strip plus slot grid for the draft service; slots come from
 * `GET /availability` with a local grid until the backend is configured.
 */
export default function ScheduleScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const draft = useBookingDraft();
  const service = useService(slug);
  const active = draft && draft.serviceSlug === slug ? draft : null;

  const [days] = useState(buildDays);
  const [selectedISO, setSelectedISO] = useState(
    () => getBookingDraft()?.schedule?.dateISO ?? defaultDateISO(),
  );
  const [selectedTime, setSelectedTime] = useState<string | null>(
    () => getBookingDraft()?.schedule?.startTime ?? null,
  );
  const [findingNext, setFindingNext] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const { slots, loading, error, refresh } = useAvailability(slug, selectedISO);

  useEffect(() => {
    if (!slug) return;
    const current = getBookingDraft();
    if (!current || current.serviceSlug !== slug) startDraft(slug, servicePricing(service));
  }, [slug, service]);

  const { requestExit, requestBack, sheet } = useDraftExit({ step: 'schedule' });
  const schema = schemaForScope(active?.scope);
  const ready = useDraftGuard(slug, {
    requiresItems:
      activeServiceItems(service).length > 0 && hasItemSelector(schema as any),
    pickup: isPickupService(service),
  });

  if (!ready || !active) return <View style={styles.screen} />;

  const pickup = isPickupService(service);

  const today = new Date();
  const isToday = sameDay(selectedISO, today);
  const selectedDate = parseISODate(selectedISO);
  const index = days.findIndex((day) => toISODate(day) === selectedISO);
  // Every hour of the day is bookable; only a start that has already passed is closed.
  const visibleSlots = slots.filter((slot) => {
    if (!isToday) return true;
    const [hour, minute] = slot.time.split(':').map(Number);
    const start = new Date(selectedDate);
    start.setHours(hour, minute, 0, 0);
    return start.getTime() > today.getTime();
  });

  const quote = price(active);
  const summary = selectedTime
    ? repeatSummary(active.details.frequency, selectedISO, selectedTime)
    : null;
  const caption = selectedTime
    ? `${selectedDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · ${slotLabel(selectedTime)}`
    : 'Pick a date and time';

  const onSelectDate = (iso: string) => {
    setSelectedISO(iso);
    setSelectedTime(null);
    patchDraft({ schedule: undefined });
  };

  const onSelectTime = (time: string) => {
    setSelectedTime(time);
    patchDraft({ schedule: { dateISO: selectedISO, startTime: time } });
  };

  const shiftWeek = (direction: -1 | 1) => {
    const target = days[index + direction * 7];
    if (!target) return;
    onSelectDate(toISODate(target));
  };

  const seeNextAvailableDay = async () => {
    if (findingNext) return;
    setFindingNext(true);
    try {
      for (let offset = Math.max(index, 0) + 1; offset < days.length; offset += 1) {
        const nextISO = toISODate(days[offset]);
        const nextSlots = await getAvailability({
          serviceSlug: slug,
          dateISO: nextISO,
        });
        if (nextSlots.some((slot) => slot.available)) {
          onSelectDate(nextISO);
          return;
        }
      }
      Alert.alert('No times available', 'Please try another week or contact support.');
    } catch {
      Alert.alert('Could not check times', 'Please try again or contact support.');
    } finally {
      setFindingNext(false);
    }
  };

  const onNext = () => {
    router.push({ pathname: '/book/[slug]/location', params: { slug } });
  };

  return (
    <View style={styles.screen}>
      <TopBar
        title={service?.name ?? 'Schedule'}
        onBack={requestBack}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close and save options"
            hitSlop={8}
            onPress={requestExit}
            style={styles.close}>
            <X size={22} color={colors.text} strokeWidth={2} />
          </Pressable>
        }
      />
      <StepperHeader current={2} />
      {sheet}

      <KeyboardScreen
        contentContainerStyle={styles.content}
        footer={
          <SummaryBar
            caption={caption}
            total={service?.pricingMode === 'quote' ? 0 : quote.total}
            valueLabel={service?.pricingMode === 'quote' ? 'Custom quote' : undefined}
            actionLabel="Next"
            onPress={onNext}
            disabled={!selectedTime}
            onDetailsPress={() => setSummaryOpen(true)}
          />
        }>
        <View style={styles.intro}>
          <Text style={styles.title} maxFontSizeMultiplier={1.3}>
            {pickup ? 'Pickup time' : 'Pick a date and time'}
          </Text>
          <Text style={styles.subtitle} maxFontSizeMultiplier={1.3}>
            {pickup ? 'Choose when we should collect your laundry.' : 'Every hour of the day can be booked.'}
          </Text>
        </View>

        {active.rebookedFrom ? (
          <View style={styles.rebook}>
            <Repeat size={18} color={colors.green700} strokeWidth={2} />
            <Text style={styles.rebookText} maxFontSizeMultiplier={1.3}>
              Details, extras and address copied from booking {active.rebookedFrom}. Choose a new
              time to continue.
            </Text>
          </View>
        ) : null}

        <View style={styles.monthRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous week"
            accessibilityState={{ disabled: index < 7 }}
            disabled={index < 7}
            onPress={() => shiftWeek(-1)}
            style={[styles.monthButton, index < 7 && styles.monthButtonOff]}>
            <ChevronLeft size={20} color={index < 7 ? colors.disabledText : colors.text} />
          </Pressable>
          <Text style={styles.month} maxFontSizeMultiplier={1.2}>
            {monthLabel(selectedDate)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next week"
            accessibilityState={{ disabled: index < 0 || index + 7 >= days.length }}
            disabled={index < 0 || index + 7 >= days.length}
            onPress={() => shiftWeek(1)}
            style={[
              styles.monthButton,
              (index < 0 || index + 7 >= days.length) && styles.monthButtonOff,
            ]}>
            <ChevronRight
              size={20}
              color={index < 0 || index + 7 >= days.length ? colors.disabledText : colors.text}
            />
          </Pressable>
        </View>

        <DateStrip days={days} selectedISO={selectedISO} onSelect={onSelectDate} />

        <View style={styles.slots}>
          <Text style={styles.label} maxFontSizeMultiplier={1.3}>
            {pickup ? 'Pickup time' : 'Start time'}
          </Text>

          {isToday ? (
            <View style={styles.note}>
              <Info size={16} color={colors.textMuted} strokeWidth={2} />
              <Text style={styles.noteText} maxFontSizeMultiplier={1.3}>
                Same-day requests start at the next open hour.
              </Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.error}>
              <Text style={styles.errorText} maxFontSizeMultiplier={1.3}>
                {error}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading times"
                hitSlop={8}
                onPress={refresh}>
                <Text style={styles.errorLink} maxFontSizeMultiplier={1.3}>
                  Retry
                </Text>
              </Pressable>
            </View>
          ) : null}

          {loading ? (
            <>
              <View style={styles.skeletonGrid} accessibilityLabel="Checking availability">
                {Array.from({ length: 6 }, (_, index) => (
                  <Skeleton key={index} style={styles.skeletonChip} />
                ))}
              </View>
              <RetryHint />
            </>
          ) : visibleSlots.length === 0 ? (
            <View style={styles.empty}>
              <EmptyState
                icon={CalendarX2}
                title="No times left on this day"
                body="Every start time is taken or too close to book. We can find the next day with availability."
                actionLabel="See next available day"
                onAction={seeNextAvailableDay}
                actionLoading={findingNext}
              />
            </View>
          ) : (
            <SlotChips slots={visibleSlots} value={selectedTime} onSelect={onSelectTime} />
          )}
        </View>

        {summary ? (
          <View style={styles.repeat}>
            <Repeat size={18} color={colors.green700} strokeWidth={2} />
            <View style={styles.repeatBody}>
              <Text style={styles.repeatTitle} maxFontSizeMultiplier={1.3}>
                {summary}
              </Text>
              <Text style={styles.repeatCaption} maxFontSizeMultiplier={1.3}>
                You can skip or reschedule any visit.
              </Text>
            </View>
          </View>
        ) : null}

        <View style={styles.banner}>
          <Clock size={18} color={colors.green700} strokeWidth={2} />
          <Text style={styles.bannerText} maxFontSizeMultiplier={1.3}>
            Free to change or cancel up to 24 hours before.
          </Text>
        </View>
      </KeyboardScreen>

      <SummarySheet
        draft={active}
        onClose={() => setSummaryOpen(false)}
        scheduleLabel={summary ?? undefined}
        serviceName={service?.name}
        visible={summaryOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  close: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  content: { paddingVertical: space[4], paddingBottom: space[8], gap: space[4] },
  intro: { paddingHorizontal: space[4], gap: space[1] },
  title: { ...text.h2 },
  subtitle: { ...text.caption },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[4],
  },
  monthButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  monthButtonOff: { backgroundColor: colors.disabledBg },
  month: { ...text.h3 },
  slots: { paddingHorizontal: space[4], gap: space[3], marginTop: space[1] },
  label: { ...text.h3 },
  note: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  rebook: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    backgroundColor: colors.successBg,
    borderRadius: radius.input,
    padding: space[3],
    marginHorizontal: space[4],
  },
  rebookText: { ...text.bodyM, color: colors.green700, flex: 1 },
  noteText: { ...text.caption, flex: 1 },
  skeletonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  skeletonChip: {
    width: '31%',
    height: 44,
    borderRadius: 12,
  },
  empty: {
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    backgroundColor: colors.errorBg,
    borderRadius: radius.input,
    padding: space[3],
  },
  errorText: { ...text.caption, color: colors.error, flex: 1 },
  errorLink: { ...text.bodyM, fontFamily: font.bodySemi, color: colors.error, fontSize: 13 },
  repeat: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    backgroundColor: colors.successBg,
    borderRadius: radius.input,
    padding: space[3],
    marginHorizontal: space[4],
  },
  repeatBody: { flex: 1, gap: 2 },
  repeatTitle: { ...text.bodyM, color: colors.green700, fontFamily: font.bodySemi },
  repeatCaption: { ...text.caption, color: colors.green700 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    backgroundColor: colors.surface,
    borderRadius: radius.input,
    padding: space[3],
    marginHorizontal: space[4],
  },
  bannerText: { ...text.caption, flex: 1 },
});
