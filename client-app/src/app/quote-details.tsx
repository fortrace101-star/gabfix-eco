import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { CalendarDays, Check, Clock3, MapPin, Sparkles, X } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { slotLabel } from '@/components/booking/slot-chips';
import { Button } from '@/components/ui/button';
import { TopBar } from '@/components/ui/top-bar';
import type { ServerQuoteRequest, ServerQuoteStatus } from '@/lib/api/quotes';
import { hasApiBaseUrl } from '@/lib/config';
import { shortDate } from '@/lib/plans';
import { respondToServerQuote } from '@/lib/quote-response';
import { syncQuoteRequests, useQuoteRequestsSynced, useServerQuoteRequests } from '@/store/quotes';
import { colors, font, radius, shadow, space, text } from '@/theme';
import { ugx } from '@/utils/format';

const STATUS_LABELS: Record<ServerQuoteStatus, string> = {
  requested: 'Awaiting quote',
  inspection_required: 'Inspection needed',
  inspection_scheduled: 'Inspection scheduled',
  inspected: 'Inspected',
  quoted: 'Quote ready',
  accepted: 'Accepted',
  declined: 'Closed',
  expired: 'Expired',
};

const STATUS_TONES: Record<ServerQuoteStatus, { bg: string; fg: string }> = {
  requested: { bg: colors.warningBg, fg: colors.yellow800 },
  inspection_required: { bg: colors.warningBg, fg: colors.yellow800 },
  inspection_scheduled: { bg: colors.infoBg, fg: colors.info },
  inspected: { bg: colors.infoBg, fg: colors.info },
  quoted: { bg: colors.successBg, fg: colors.success },
  accepted: { bg: colors.successBg, fg: colors.success },
  declined: { bg: colors.disabledBg, fg: colors.textMuted },
  expired: { bg: colors.disabledBg, fg: colors.textMuted },
};

const dayLabel = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

const timeLabel = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return slotLabel(
    `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
  );
};

const statusNote = (quote: ServerQuoteRequest): string | null => {
  switch (quote.status) {
    case 'requested':
      return 'Our team is pricing your request. We reply within 24 hours.';
    case 'inspection_required':
      return 'We will call you to book a short inspection before pricing the job.';
    case 'inspection_scheduled':
      return 'An inspector will visit the space, then we send the quote.';
    case 'inspected':
      return 'The inspection is done. We are preparing the quote.';
    case 'accepted':
      return 'You accepted this quote. Your booking is confirmed in Upcoming.';
    case 'declined':
      return 'This quote was declined and closed.';
    case 'expired':
      return 'This quote has expired. Request a new one to continue.';
    default:
      return null;
  }
};

/** Full details of one quote request, so the customer can read it before accepting. */
export default function QuoteDetailsScreen() {
  const params = useLocalSearchParams<{ quoteId?: string }>();
  const quoteId = typeof params.quoteId === 'string' ? params.quoteId : '';
  const requests = useServerQuoteRequests();
  const synced = useQuoteRequestsSynced();
  const quote = requests.find((item) => item.quoteId === quoteId) ?? null;
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);

  useEffect(() => {
    void syncQuoteRequests();
  }, []);

  // A quote can be sent while this screen is open, so re-pull on focus, on return
  // from the background, and on a timer while it stays open.
  useFocusEffect(
    useCallback(() => {
      void syncQuoteRequests();
    }, []),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void syncQuoteRequests();
    });
    return () => subscription.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!hasApiBaseUrl) return undefined;
      const timer = setInterval(() => void syncQuoteRequests(), 30_000);
      return () => clearInterval(timer);
    }, []),
  );

  const goToBookings = (tab: 'upcoming' | 'requests') => {
    router.replace({
      pathname: '/(tabs)/bookings',
      params: { tab, ts: String(Date.now()) },
    });
  };

  const onAccept = async () => {
    if (!quote || busy) return;
    setBusy('accept');
    try {
      const ok = await respondToServerQuote(quote, 'accept');
      if (ok) goToBookings('upcoming');
    } finally {
      setBusy(null);
    }
  };

  const confirmDecline = () => {
    if (!quote || busy) return;
    Alert.alert('Decline this quote?', 'The booking will stay closed unless you request a new one.', [
      { text: 'Keep quote', style: 'cancel' },
      {
        text: 'Decline',
        style: 'destructive',
        onPress: () => {
          setBusy('decline');
          void respondToServerQuote(quote, 'decline')
            .then((ok) => {
              if (ok) goToBookings('requests');
            })
            .finally(() => setBusy(null));
        },
      },
    ]);
  };

  if (!quote) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <TopBar title="Quote" onBack={() => router.back()} />
        <View style={styles.center}>
          {synced ? (
            <>
              <Text style={styles.emptyTitle}>Quote not found</Text>
              <Text style={styles.emptyBody}>
                It may have changed status. Go back to Bookings → Requests to see the latest.
              </Text>
            </>
          ) : (
            <ActivityIndicator color={colors.green500} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const tone = STATUS_TONES[quote.status];
  const note = statusNote(quote);
  const quoted = quote.status === 'quoted';
  const amount = quote.amount ?? quote.bookingTotal;
  const when = quote.scheduledStartISO
    ? `${dayLabel(quote.scheduledStartISO)} · ${timeLabel(quote.scheduledStartISO)}`
    : null;
  const where = [quote.area, quote.street].filter(Boolean).join(' · ') || null;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <TopBar title="Quote" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <View style={styles.head}>
            <View style={styles.headText}>
              <Text style={styles.service} maxFontSizeMultiplier={1.3}>
                {quote.serviceName}
              </Text>
              <Text style={styles.reference} maxFontSizeMultiplier={1.2}>
                {quote.reference}
              </Text>
            </View>
            <View style={[styles.chip, { backgroundColor: tone.bg }]}>
              <Text style={[styles.chipText, { color: tone.fg }]} maxFontSizeMultiplier={1.2}>
                {STATUS_LABELS[quote.status]}
              </Text>
            </View>
          </View>

          <View style={styles.amountBlock}>
            <Sparkles size={18} color={colors.green700} strokeWidth={2} />
            {amount !== null && quote.status !== 'requested' && quote.status !== 'inspection_required' && quote.status !== 'inspected' ? (
              <View style={styles.amountText}>
                <Text style={styles.amountLabel} maxFontSizeMultiplier={1.2}>
                  {quoted ? 'Quoted price' : 'Booking price'}
                </Text>
                <Text style={styles.amount} maxFontSizeMultiplier={1.3}>
                  {ugx(amount)}
                </Text>
              </View>
            ) : (
              <Text style={styles.pendingAmount} maxFontSizeMultiplier={1.3}>
                Price to confirm
              </Text>
            )}
          </View>

          {quote.status === 'quoted' && quote.expiresAtISO ? (
            <View style={styles.metaRow}>
              <Clock3 size={16} color={colors.textMuted} strokeWidth={2} />
              <Text style={styles.metaText} maxFontSizeMultiplier={1.2}>
                Valid until {shortDate(quote.expiresAtISO.slice(0, 10))}
              </Text>
            </View>
          ) : null}
        </View>

        {quote.description ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
              What the quote covers
            </Text>
            <Text style={styles.body} maxFontSizeMultiplier={1.3}>
              {quote.description}
            </Text>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
            Request details
          </Text>
          {when ? (
            <View style={styles.metaRow}>
              <CalendarDays size={16} color={colors.textMuted} strokeWidth={2} />
              <Text style={styles.metaText} maxFontSizeMultiplier={1.2}>
                Requested for {when}
              </Text>
            </View>
          ) : null}
          {where ? (
            <View style={styles.metaRow}>
              <MapPin size={16} color={colors.textMuted} strokeWidth={2} />
              <Text style={styles.metaText} maxFontSizeMultiplier={1.2}>
                {where}
              </Text>
            </View>
          ) : null}
          {quote.inspectionAtISO ? (
            <View style={styles.metaRow}>
              <CalendarDays size={16} color={colors.green700} strokeWidth={2} />
              <Text style={styles.metaText} maxFontSizeMultiplier={1.2}>
                Inspection on {dayLabel(quote.inspectionAtISO)} · {timeLabel(quote.inspectionAtISO)}
              </Text>
            </View>
          ) : null}
          {note ? (
            <View style={styles.note}>
              <Text style={styles.noteText} maxFontSizeMultiplier={1.3}>
                {note}
              </Text>
            </View>
          ) : null}
        </View>

        {quoted ? (
          <View style={styles.actions}>
            <Text style={styles.acceptNote} maxFontSizeMultiplier={1.2}>
              Accepting confirms the booking at this price. No payment is taken now.
            </Text>
            <Button
              label={busy === 'accept' ? 'Accepting…' : 'Accept quote'}
              onPress={() => void onAccept()}
              loading={busy === 'accept'}
              disabled={busy !== null}
              icon={Check}
            />
            <Button
              label="Decline"
              variant="dangerGhost"
              style={{ borderWidth: 1.5, borderColor: colors.error }}
              onPress={confirmDecline}
              loading={busy === 'decline'}
              disabled={busy !== null}
              icon={X}
            />
          </View>
        ) : null}

        {quote.status === 'accepted' ? (
          <Button label="View in Upcoming" onPress={() => goToBookings('upcoming')} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[5], gap: space[2] },
  emptyTitle: { ...text.h3, textAlign: 'center' },
  emptyBody: { ...text.caption, textAlign: 'center' },
  content: { padding: space[4], paddingBottom: space[10], gap: space[3] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[3],
    ...shadow.card,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  headText: { flex: 1, gap: 2 },
  service: { ...text.h3 },
  reference: { ...text.caption },
  chip: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { fontSize: 12, fontFamily: font.bodySemi },
  amountBlock: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  amountText: { flex: 1, gap: 1 },
  amountLabel: { ...text.caption },
  amount: { ...text.h2, color: colors.green700 },
  pendingAmount: { ...text.h3, color: colors.textMuted },
  sectionTitle: { ...text.h3 },
  body: { ...text.bodyM, color: colors.text },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaText: { ...text.caption, flex: 1 },
  note: {
    borderRadius: radius.input,
    padding: space[3],
    backgroundColor: colors.green50,
  },
  noteText: { ...text.caption, color: colors.green700 },
  actions: { gap: space[2], marginTop: space[1] },
  acceptNote: { ...text.caption, textAlign: 'center' },
});
