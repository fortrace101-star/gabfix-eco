import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  MessageCircle,
  Pencil,
  Printer,
  Smartphone,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { formatMoney } from '@/lib/format';
import {
  fetchLaundryOrder,
  fetchLaundryTicket,
  LAUNDRY_STAGES,
  laundryReceiptDocument,
  markReadyNotified,
  nextStage,
  promisedLabel,
  readyMessage,
  recordLaundryPayment,
  setLaundryStage,
  smsLink,
  STAGE_LABELS,
  whatsappLink,
  type LaundryStage,
} from '@/lib/laundry';
import { shareDocument } from '@/lib/receipt-export';
import { useAuth } from '@/store/auth';
import { colors, font, radius, shadow, space, text } from '@/theme';

export default function LaundryOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { role } = useAuth();
  const canWrite = role === 'laundry_operator';

  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'app'>('cash');
  const [stageNote, setStageNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const detail = useQuery({
    queryKey: ['laundry', 'order', id],
    queryFn: () => fetchLaundryOrder(id),
    enabled: !!id,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['laundry'] }),
      queryClient.invalidateQueries({ queryKey: ['home'] }),
    ]);
  };

  const payment = useMutation({
    mutationFn: async () => {
      const value = Number(amount);
      if (!value || value <= 0) throw new Error('Enter a payment amount.');
      return recordLaundryPayment(id, value, method);
    },
    onSuccess: async () => {
      setAmount('');
      await refresh();
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const stage = useMutation({
    mutationFn: async (target: LaundryStage) => setLaundryStage(id, target, stageNote),
    onSuccess: async () => {
      setStageNote('');
      await refresh();
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const notified = useMutation({
    mutationFn: () => markReadyNotified(id),
    onSuccess: refresh,
    onError: (mutationError) => setError(mutationError.message),
  });

  const ticket = useMutation({
    mutationFn: async () => {
      const payload = await fetchLaundryTicket(id);
      await shareDocument(laundryReceiptDocument(payload), payload.reference);
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  if (detail.isLoading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.green500} style={{ marginTop: space[10] }} />
      </SafeAreaView>
    );
  }

  if (detail.error || !detail.data) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
            <ArrowLeft size={22} color={colors.text} />
          </Pressable>
          <Text style={styles.headerTitle}>Order</Text>
        </View>
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>Could not load order</Text>
          <Text style={styles.caption}>{detail.error?.message ?? 'Unknown order'}</Text>
          <Button label="Try again" variant="secondary" onPress={() => void detail.refetch()} />
        </View>
      </SafeAreaView>
    );
  }

  const { order, summary, lines, payments, events } = detail.data;
  const appOrder = Boolean(order.booking_id);
  const current: LaundryStage = order.status;
  const target = nextStage(current);
  const balance = Number(summary.balance ?? 0);
  const isReady = current === 'ready' || current === 'delivered';

  const showReadyMessage = async (channel: 'whatsapp' | 'sms') => {
    try {
      const payload = await fetchLaundryTicket(id);
      if (!payload.customer_phone) {
        Alert.alert('No phone number', 'Add a customer phone before sending the ready message.');
        return;
      }
      const message = readyMessage(payload);
      const link =
        channel === 'whatsapp'
          ? whatsappLink(payload.customer_phone, message)
          : smsLink(payload.customer_phone, message);

      await Linking.openURL(link);
      Alert.alert('Mark as sent?', 'Only confirm once the message has actually gone out.', [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Mark as sent', onPress: () => notified.mutate() },
      ]);
    } catch (readyError) {
      setError(readyError instanceof Error ? readyError.message : 'Could not open the ready message.');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <View style={styles.headerBody}>
          <Text style={styles.headerTitle}>{order.reference}</Text>
          <Text style={styles.caption}>
            {appOrder ? 'App order · ' : ''}
            {summary.customer_name || 'Walk-in customer'} · {promisedLabel(order.promised_at)}
          </Text>
        </View>
        {canWrite && current !== 'delivered' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit order"
            onPress={() => router.push(`/laundry/new?id=${id}`)}
            hitSlop={8}>
            <Pencil size={19} color={colors.green700} />
          </Pressable>
        ) : null}
      </View>

      <KeyboardAwareScrollView
        bottomOffset={24}
        contentContainerStyle={styles.scroll}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={detail.isRefetching}
            onRefresh={() => void detail.refetch()}
            tintColor={colors.green500}
          />
        }>
        <View style={styles.stageCard}>
          <View style={styles.stageRow}>
            {LAUNDRY_STAGES.map((value, index) => {
              const reached = LAUNDRY_STAGES.indexOf(current) >= index;
              return (
                <View key={value} style={styles.stageStep}>
                  <View style={[styles.stageDot, reached && styles.stageDotOn]}>
                    {reached ? <Check size={12} color={colors.surface} strokeWidth={3} /> : null}
                  </View>
                  <Text style={[styles.stageLabel, reached && styles.stageLabelOn]}>{STAGE_LABELS[value]}</Text>
                </View>
              );
            })}
          </View>

          {canWrite && target ? (
            <>
              <TextInput
                accessibilityLabel="Stage note"
                value={stageNote}
                onChangeText={setStageNote}
                placeholder="Optional note for this stage"
                placeholderTextColor={colors.placeholder}
                style={styles.noteInput}
              />
              <Button
                label={`Move to ${STAGE_LABELS[target]}`}
                onPress={() => stage.mutate(target)}
                loading={stage.isPending}
              />
            </>
          ) : current === 'delivered' ? (
            <Text style={styles.deliveredNote}>Delivered — this order is closed.</Text>
          ) : (
            <Text style={styles.caption}>Only the laundry operator can advance the stage.</Text>
          )}
        </View>

        {isReady && canWrite ? (
          <View style={styles.readyCard}>
            <Text style={styles.cardTitle}>Ready message</Text>
            <Text style={styles.caption}>
              {order.ready_notified_at
                ? `Marked sent ${new Date(order.ready_notified_at).toLocaleString('en-GB')}.`
                : 'Send it yourself on WhatsApp or SMS, then mark it sent.'}
            </Text>
            <View style={styles.actionsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void showReadyMessage('whatsapp')}
                style={styles.softButton}>
                <MessageCircle size={16} color={colors.green700} />
                <Text style={styles.softButtonText}>WhatsApp</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void showReadyMessage('sms')}
                style={styles.softButton}>
                <Smartphone size={16} color={colors.green700} />
                <Text style={styles.softButtonText}>SMS</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Customer</Text>
          <Text style={styles.bodyText}>{summary.customer_name || 'Walk-in customer'}</Text>
          <Text style={styles.caption}>{summary.customer_phone || 'No phone number'}</Text>
          {appOrder ? (
            <Text style={styles.appOrderNote}>
              App order · Paid {formatMoney(summary.paid ?? 0)}
            </Text>
          ) : null}
          <View style={styles.metaGrid}>
            <Meta label="Promised" value={promisedLabel(order.promised_at)} />
            <Meta label="Weight" value={order.weight_kg != null ? `${order.weight_kg} kg` : '—'} />
            <Meta label="Pieces" value={order.piece_count != null ? String(order.piece_count) : '—'} />
            <Meta label="Created" value={new Date(order.created_at).toLocaleDateString('en-GB')} />
          </View>
          {order.notes ? <Text style={styles.notes}>{order.notes}</Text> : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Items</Text>
          {lines.map((line) => (
            <View key={line.id} style={styles.lineRow}>
              <View style={styles.lineBody}>
                <Text style={styles.bodyText}>{line.description}</Text>
                <Text style={styles.caption}>
                  {line.quantity} {line.unit === 'kg' ? 'kg' : 'item(s)'} × {formatMoney(line.unit_price)}
                </Text>
              </View>
              <Text style={styles.lineAmount}>{formatMoney(line.amount)}</Text>
            </View>
          ))}
          {!lines.length ? <Text style={styles.caption}>No items saved on this order.</Text> : null}

          <View style={styles.totals}>
            <TotalRow label="Total" value={formatMoney(summary.total ?? 0)} />
            <TotalRow label="Paid" value={formatMoney(summary.paid ?? 0)} />
            <TotalRow
              label={summary.part_paid ? 'Balance (part paid)' : 'Balance'}
              value={formatMoney(balance)}
              emphasis
            />
          </View>
        </View>

        {canWrite && !appOrder ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Record payment</Text>
            <View style={styles.row}>
              <TextInput
                accessibilityLabel="Payment amount"
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder={`Up to ${formatMoney(balance)}`}
                placeholderTextColor={colors.placeholder}
                style={styles.amountInput}
              />
              <View style={styles.methodToggle}>
                {(['cash', 'app'] as const).map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: method === value }}
                    onPress={() => setMethod(value)}
                    style={[styles.methodOption, method === value && styles.methodOptionOn]}>
                    <Text style={[styles.methodText, method === value && styles.methodTextOn]}>
                      {value === 'cash' ? 'Cash' : 'Mobile'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <Button
              label={balance > 0 ? 'Record payment' : 'Nothing outstanding'}
              variant="secondary"
              disabled={balance <= 0}
              loading={payment.isPending}
              onPress={() => {
                setError(null);
                payment.mutate();
              }}
            />
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setError(null);
            ticket.mutate();
          }}
          style={styles.ticketButton}>
          <Printer size={17} color={colors.green700} />
          <Text style={styles.softButtonText}>Ticket / print</Text>
          <ChevronRight size={17} color={colors.textMuted} />
        </Pressable>

        {payments.length ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Payments</Text>
            {payments.map((row) => (
              <View key={row.id} style={styles.lineRow}>
                <View style={styles.lineBody}>
                  <Text style={styles.bodyText}>{row.method === 'cash' ? 'Cash' : 'Mobile money'}</Text>
                  <Text style={styles.caption}>
                    {new Date(row.paid_at ?? row.created_at).toLocaleString('en-GB')}
                    {row.status !== 'paid' ? ` · ${row.status}` : ''}
                  </Text>
                </View>
                <Text style={styles.lineAmount}>{formatMoney(row.amount)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {events.length ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>History</Text>
            {events.map((event) => (
              <View key={event.id} style={styles.eventRow}>
                <Text style={styles.eventDot}>•</Text>
                <View style={styles.lineBody}>
                  <Text style={styles.bodyText}>{STAGE_LABELS[event.status]}</Text>
                  <Text style={styles.caption}>
                    {new Date(event.created_at).toLocaleString('en-GB')}
                    {event.note ? ` · ${event.note}` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {error ? (
          <Pressable accessibilityRole="alert" onPress={() => setError(null)} style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
            <Text style={styles.caption}>Tap to dismiss</Text>
          </Pressable>
        ) : null}

        {!canWrite ? (
          <Text style={styles.readOnly}>Read-only view. Only the laundry operator can change this order.</Text>
        ) : null}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.meta}>
      <Text style={styles.caption}>{label}</Text>
      <Text style={styles.bodyText}>{value}</Text>
    </View>
  );
}

function TotalRow({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <View style={styles.totalRow}>
      <Text style={[styles.caption, emphasis && styles.totalEmphasis]}>{label}</Text>
      <Text style={[styles.bodyText, emphasis && styles.totalEmphasis]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[3],
  },
  headerBody: { flex: 1, gap: 1 },
  headerTitle: { ...text.h2 },
  scroll: { paddingHorizontal: space[4], paddingBottom: space[10], gap: space[3] },
  stageCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[4],
    gap: space[3],
    ...shadow.card,
  },
  stageRow: { flexDirection: 'row', justifyContent: 'space-between' },
  stageStep: { alignItems: 'center', gap: 4, flex: 1 },
  stageDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.disabledBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageDotOn: { backgroundColor: colors.green500 },
  stageLabel: { ...text.caption, fontSize: 10, textAlign: 'center' },
  stageLabelOn: { color: colors.green700, fontFamily: font.bodySemi },
  noteInput: {
    minHeight: 42,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.input,
    paddingHorizontal: space[3],
    fontFamily: font.body,
    fontSize: 14,
    color: colors.text,
  },
  deliveredNote: { ...text.bodyM, color: colors.green700 },
  readyCard: {
    backgroundColor: colors.yellow50,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.yellow200,
    padding: space[4],
    gap: space[2],
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[4],
    gap: space[2],
  },
  cardTitle: { ...text.h3 },
  bodyText: { ...text.bodyM },
  caption: { ...text.caption },
  appOrderNote: {
    ...text.bodyM,
    color: colors.green700,
    fontFamily: font.bodySemi,
    marginTop: space[1],
  },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3], marginTop: space[2] },
  meta: { minWidth: '45%', gap: 1 },
  notes: {
    marginTop: space[2],
    padding: space[3],
    borderRadius: radius.input,
    backgroundColor: colors.bg,
    ...text.body,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  lineBody: { flex: 1, gap: 1 },
  lineAmount: { ...text.bodyM, fontVariant: ['tabular-nums'] },
  totals: { marginTop: space[2], gap: space[1] },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between' },
  totalEmphasis: { ...text.h3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  amountInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.input,
    paddingHorizontal: space[3],
    fontFamily: font.body,
    fontSize: 15,
    color: colors.text,
  },
  methodToggle: { flexDirection: 'row', backgroundColor: colors.bg, borderRadius: radius.pill, padding: 2 },
  methodOption: { paddingHorizontal: space[3], paddingVertical: space[2], borderRadius: radius.pill },
  methodOptionOn: { backgroundColor: colors.yellow500 },
  methodText: { ...text.caption },
  methodTextOn: { color: colors.green900, fontFamily: font.bodySemi },
  ticketButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    backgroundColor: colors.surface,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
  },
  softButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  softButtonText: { ...text.bodyM, color: colors.green700, flex: 1 },
  actionsRow: { flexDirection: 'row', gap: space[2], marginTop: space[1] },
  eventRow: { flexDirection: 'row', gap: space[2], paddingVertical: space[1] },
  eventDot: { ...text.body, color: colors.green500 },
  errorBox: {
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.errorBg,
    borderRadius: radius.input,
    padding: space[3],
    gap: 2,
  },
  errorText: { ...text.body, color: colors.error },
  readOnly: { ...text.caption, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[3] },
  emptyTitle: { ...text.h3 },
});
