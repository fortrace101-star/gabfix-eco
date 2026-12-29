import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Banknote,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
} from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DetailsSection } from '@/components/details-section';
import { JobChecklist } from '@/components/job-checklist';
import { JobPhotos } from '@/components/job-photos';
import { useIsOnline } from '@/components/offline-banner';
import { PrimaryActionBar } from '@/components/primary-action-bar';
import { SharingStatus, type SharingState } from '@/components/sharing-status';
import { StageProgress } from '@/components/stage-progress';
import { Button } from '@/components/ui/button';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { TextField } from '@/components/ui/text-field';
import { isOfflineError, queueAction } from '@/lib/action-queue';
import { archiveBookingChat } from '@/lib/chat-archive';
import { formatDay, formatMoney, formatWindow } from '@/lib/format';
import { openDirections, stageFor } from '@/lib/job-stage';
import {
  getLastSend,
  hasLocationPermission,
  isLocationSharingActive,
  sendLocationNow,
  startLocationSharing,
  stopLocationSharing,
  type LastSend,
} from '@/lib/location-sharing';
import { formatUGPhone, toUgE164 } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, radius, shadow, space, text } from '@/theme';

type JobDetail = {
  id: string;
  reference: string;
  status: string;
  source: string;
  scheduled_start: string;
  scheduled_end: string;
  total_price: number | null;
  billed_hours: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  notes: string | null;
  addresses: {
    line1: string;
    line2: string | null;
    area: string | null;
    notes: string | null;
    latitude: number | null;
    longitude: number | null;
  } | null;
  booking_items: {
    quantity: number;
    price: number | null;
    option_name: string | null;
    services: { name: string; description: string | null; pricing_type: string } | null;
  }[];
  job_assignments: {
    crew_role: string;
    status: string;
    technician_id: string;
    technician_profiles: { display_name: string | null } | null;
  }[];
  payments: { amount: number; method: string; status: string; paid_at: string | null }[];
  booking_status_history: { from_status: string | null; to_status: string; changed_at: string }[];
};

async function fetchJob(id: string): Promise<JobDetail> {
  const { data, error } = await supabase
    .from('bookings')
    .select(
      'id, reference, status, source, scheduled_start, scheduled_end, total_price, billed_hours, customer_name, customer_phone, notes, addresses(line1, line2, area, notes, latitude, longitude), booking_items(quantity, price, option_name, services(name, description, pricing_type)), job_assignments(crew_role, status, technician_id, technician_profiles(display_name)), payments(amount, method, status, paid_at), booking_status_history(from_status, to_status, changed_at)',
    )
    .eq('id', id)
    .single();

  if (error) throw new Error(error.message);
  return data as unknown as JobDetail;
}

type JobAction = 'on_the_way' | 'start_job' | 'complete_job';

const ACTION_LABELS: Record<JobAction, string> = {
  on_the_way: 'On the way',
  start_job: 'Start job',
  complete_job: 'Complete job',
};

const ACTION_RPCS = {
  on_the_way: 'set_booking_on_the_way',
  start_job: 'start_job',
  complete_job: 'complete_job',
} as const;

function ActionPill({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
      {icon}
      <Text style={styles.pillText}>{label}</Text>
    </Pressable>
  );
}

export default function JobDetailScreen() {
  // `section` travels with a push so the staff member lands on the part of the
  // job the message is about. It is optional and does not change the layout.
  const params = useLocalSearchParams<{ id: string; section?: string }>();
  const id = params.id;
  // The section is a hint about where the push landed; it never changes the
  // layout or the actions.
  const section = typeof params.section === 'string' ? params.section : undefined;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const online = useIsOnline();
  const [finishing, setFinishing] = useState(false);
  const [sectionNote, setSectionNote] = useState<string | null>(null);
  const [hours, setHours] = useState('');
  const [cash, setCash] = useState('');
  const [sharing, setSharing] = useState(false);
  const [permission, setPermission] = useState<boolean | null>(null);
  const [stopped, setStopped] = useState(false);
  const [lastSend, setLastSend] = useState<LastSend | null>(null);
  const [retrying, setRetrying] = useState(false);

  // A deep link to a section is a one-off hint: the staff member sees where
  // the push landed and the note clears itself after a few seconds.
  useEffect(() => {
    if (!section) return;
    const label: Record<string, string> = {
      booking: 'This job',
      quote: 'The quote for this job',
      payment: 'Payments for this job',
      inspection: 'Inspection',
      handover: 'Cash handover',
      cleaner: 'Cleaner request',
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSectionNote(label[section] ?? 'This job');
    const timer = setTimeout(() => setSectionNote(null), 6_000);
    return () => clearTimeout(timer);
  }, [section]);

  const { data, error, isLoading } = useQuery({
    queryKey: ['job', id],
    queryFn: () => fetchJob(id),
    enabled: !!id,
  });

  const status = data?.status;
  const stage = status ? stageFor(status) : null;

  const refreshSharing = async () => {
    const [active, granted] = await Promise.all([
      isLocationSharingActive(),
      hasLocationPermission(),
    ]);
    setSharing(active);
    setPermission(granted);
    setStopped(granted && !active);
    setLastSend(await getLastSend());
  };

  const beginSharing = async () => {
    if (!id) return;
    const started = await startLocationSharing(id);
    setSharing(started);
    setStopped(false);
    setPermission(await hasLocationPermission());
    setLastSend(await getLastSend());
  };

  const stopSharing = () => {
    void stopLocationSharing().then(() => {
      setSharing(false);
      setStopped(true);
    });
  };

  const retrySend = async () => {
    if (!id) return;
    setRetrying(true);
    try {
      setLastSend(await sendLocationNow(id));
    } finally {
      setRetrying(false);
    }
  };

  const openMap = () => {
    if (!data?.addresses) return;
    void openDirections(data.addresses).catch(() => {
      Alert.alert('Could not open maps', 'Open your maps app and search for the address.');
    });
  };

  const running = useMutation({
    mutationFn: async ({ action, billedHours }: { action: JobAction; billedHours?: number }) => {
      const { error: rpcError } =
        action === 'complete_job'
          ? await supabase.rpc(ACTION_RPCS.complete_job, {
              p_booking: id,
              p_billed_hours: billedHours,
            })
          : await supabase.rpc(ACTION_RPCS[action], { p_booking: id });
      if (rpcError) throw new Error(rpcError.message);
    },
    onSuccess: async (_result, variables) => {
      setFinishing(false);
      setHours('');
      // Tracking starts on "On the way" and must not outlive the job.
      if (variables.action === 'on_the_way' && id) {
        await beginSharing();
      }
      if (variables.action === 'complete_job') {
        await stopLocationSharing();
        setSharing(false);
        setStopped(true);
      }
      // A finished job's chat is archived as JSONL and deleted from the database.
      if (variables.action === 'complete_job' && id) void archiveBookingChat(id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['job', id] }),
        queryClient.invalidateQueries({ queryKey: ['jobs'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]);
      // The screen stayed on a finished job with no word that it landed.
      if (variables.action === 'complete_job') {
        Alert.alert('Job completed', `${data?.reference ?? 'The job'} is marked complete.`, [
          { text: 'Back to jobs', onPress: () => router.replace('/jobs') },
        ]);
      }
    },
    onError: async (mutationError, variables) => {
      if (isOfflineError(mutationError.message)) {
        await queueAction({
          kind: 'rpc',
          name: ACTION_RPCS[variables.action],
          params: {
            p_booking: id,
            ...(variables.billedHours != null ? { p_billed_hours: variables.billedHours } : {}),
          },
          label: `${ACTION_LABELS[variables.action]} · ${data?.reference ?? id}`,
        });
        setFinishing(false);
        setHours('');
        Alert.alert(
          'Saved on this device',
          'You are offline. The status change will sync automatically when the connection is back.',
        );
        return;
      }
      Alert.alert('Could not update the job', mutationError.message);
    },
  });

  const cashMutation = useMutation({
    mutationFn: async (amount: number) => {
      const { error: rpcError } = await supabase.rpc('record_cash_payment', {
        p_booking: id,
        p_amount: amount,
      });
      if (rpcError) throw new Error(rpcError.message);
      return amount;
    },
    onSuccess: async () => {
      setCash('');
      await queryClient.invalidateQueries({ queryKey: ['job', id] });
      await queryClient.invalidateQueries({ queryKey: ['cash'] });
    },
    onError: async (mutationError, amount) => {
      if (isOfflineError(mutationError.message)) {
        await queueAction({
          kind: 'cash',
          params: { p_booking: id, p_amount: amount },
          label: `Cash · ${data?.reference ?? id}`,
        });
        setCash('');
        Alert.alert(
          'Cash saved on this device',
          'You are offline. The payment will be recorded when the connection is back.',
        );
        return;
      }
      Alert.alert('Could not record the cash', mutationError.message);
    },
  });

  const recordCash = () => {
    const parsed = Number(cash.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      Alert.alert('Check the amount', 'Enter a positive amount of cash received.');
      return;
    }
    cashMutation.mutate(parsed);
  };

  const myAssignment = data?.job_assignments.find((row) => row.technician_id === profile?.id);
  const hourly = data?.booking_items.some((line) => line.services?.pricing_type === 'hourly');
  const canTravel = !!myAssignment && (status === 'confirmed' || status === 'scheduled');
  const canStart = !!myAssignment && status === 'on_the_way';
  const canStartWithoutTravel = !!myAssignment && status === 'scheduled';
  const canComplete = !!myAssignment && status === 'in_progress';

  // Re-attach the sharing state after a reload, and never keep sharing once the job is over.
  useEffect(() => {
    if (!id || !status) return;
    if (status === 'completed' || status === 'cancelled') {
      void stopLocationSharing().then(() => {
        setSharing(false);
        setStopped(true);
        setLastSend(null);
      });
      return;
    }
    if (status === 'on_the_way' || status === 'in_progress') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void refreshSharing();
    }
  }, [id, status]);

  // Keep "Last sent" fresh while the technician is travelling.
  useEffect(() => {
    if (!id || status !== 'on_the_way') return;
    const timer = setInterval(() => {
      void getLastSend().then(setLastSend);
      void hasLocationPermission().then(setPermission);
    }, 5000);
    return () => clearInterval(timer);
  }, [id, status]);

  const sharingState: SharingState =
    permission === false
      ? 'permission'
      : stopped && !sharing
        ? 'off'
        : lastSend?.failure
          ? 'failed'
          : lastSend
            ? 'sending'
            : 'waiting';

  const confirmCompletion = async () => {
    const parsed = hours.trim() ? Number(hours.replace(',', '.')) : null;
    if (parsed !== null && (!Number.isFinite(parsed) || parsed <= 0)) {
      Alert.alert('Check the hours', 'Enter a positive number of billed hours.');
      return;
    }

    const { count } = await supabase
      .from('job_photos')
      .select('id', { count: 'exact', head: true })
      .eq('booking_id', id)
      .eq('kind', 'after');

    const proceed = () => running.mutate({ action: 'complete_job', billedHours: parsed ?? undefined });

    if ((count ?? 0) > 0) {
      proceed();
      return;
    }

    Alert.alert(
      'No completion photos',
      'Add an after photo so the customer can see the finished work. You can still complete without one.',
      [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Complete anyway', style: 'destructive', onPress: proceed },
      ],
    );
  };

  const onMainAction = () => {
    if (stage === 'assigned') {
      if (canTravel) running.mutate({ action: 'on_the_way' });
      return;
    }
    if (stage === 'on_the_way') {
      if (canStart) running.mutate({ action: 'start_job' });
      return;
    }
    if (stage === 'working') {
      if (finishing) void confirmCompletion();
      else if (canComplete) setFinishing(true);
      return;
    }
    if (stage === 'done') {
      router.replace('/jobs');
    }
  };

  const mainLabel =
    stage === 'assigned'
      ? 'On the way'
      : stage === 'on_the_way'
        ? 'I have arrived, start work'
        : stage === 'working'
          ? finishing
            ? 'Confirm completion'
            : 'Finish job'
          : stage === 'done'
            ? 'Next job'
            : null;

  const mainLoading =
    running.isPending &&
    ((stage === 'assigned' && running.variables?.action === 'on_the_way') ||
      (stage === 'on_the_way' && running.variables?.action === 'start_job') ||
      (stage === 'working' && finishing && running.variables?.action === 'complete_job'));

  const mainDisabled =
    running.isPending || (stage === 'working' && !finishing && !canComplete) ||
    (stage === 'assigned' && !canTravel) ||
    (stage === 'on_the_way' && !canStart);

  const cashPayments = data?.payments.filter((row) => row.method === 'cash') ?? [];
  const paidTotal = (data?.payments ?? [])
    .filter((row) => row.status === 'paid')
    .reduce((sum, row) => sum + Number(row.amount), 0);
  const totalPrice = Number(data?.total_price ?? 0);
  const balance = Math.max(0, totalPrice - paidTotal);

  const customerCard = data ? (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Customer</Text>
      <Text style={styles.bodyStrong}>{data.customer_name ?? 'Name not recorded'}</Text>
      {data.customer_phone ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Call the customer"
          onPress={() =>
            void Linking.openURL(`tel:${toUgE164(data.customer_phone ?? '') ?? data.customer_phone}`)
          }
          style={styles.linkRow}>
          <Phone size={16} color={colors.green500} />
          <Text style={styles.link}>{formatUGPhone(data.customer_phone)}</Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Message the customer about this job"
        onPress={() => router.push(`/chat/${data.id}` as never)}
        style={styles.linkRow}>
        <MessageCircle size={16} color={colors.green500} />
        <Text style={styles.link}>Message customer</Text>
      </Pressable>
    </View>
  ) : null;

  const whereCard = data ? (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Where</Text>
      {data.addresses ? (
        <>
          <View style={styles.linkRow}>
            <MapPin size={16} color={colors.textMuted} />
            <Text style={styles.body}>
              {data.addresses.line1}
              {data.addresses.line2 ? `, ${data.addresses.line2}` : ''}
            </Text>
          </View>
          {data.addresses.area ? <Text style={styles.caption}>{data.addresses.area}</Text> : null}
          {data.addresses.notes ? <Text style={styles.caption}>{data.addresses.notes}</Text> : null}
          {stage !== 'done' && stage !== 'closed' ? (
            <View style={styles.pillRow}>
              <ActionPill
                label="Directions"
                icon={<Navigation size={15} color={colors.green700} />}
                onPress={openMap}
              />
            </View>
          ) : null}
        </>
      ) : (
        <Text style={styles.caption}>No address recorded — confirm with the customer.</Text>
      )}
    </View>
  ) : null;

  const frequency = (() => {
    const snapshots = (data as { booking_form_snapshots?: Array<{ details?: { frequency?: unknown } }> } | null)
      ?.booking_form_snapshots;
    const raw = Array.isArray(snapshots)
      ? snapshots.find((s) => typeof s?.details?.frequency === 'string')?.details?.frequency
      : undefined;
    const labels: Record<string, string> = {
      once: 'One time',
      weekly: 'Once a week',
      severalPerWeek: 'Several times a week',
      onceWeekly: 'Once a week',
      twiceWeekly: 'Twice a week',
      threeTimesWeekly: 'Three times a week',
    };
    return typeof raw === 'string' ? (labels[raw] ?? raw) : null;
  })();

  const workCard = data ? (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Work</Text>
      {frequency ? <Text style={styles.caption}>Frequency: {frequency}</Text> : null}
      {data.booking_items.map((line, index) => {
        const unitPrice = Number(line.price ?? 0);
        const lineTotal = unitPrice * Number(line.quantity ?? 0);
        return (
          <View key={`${line.option_name ?? line.services?.name ?? 'item'}-${index}`} style={styles.line}>
            <Text style={styles.bodyStrong}>
              {line.quantity}× {line.option_name ?? line.services?.name ?? 'Service'}
              {line.option_name && line.services?.name ? ` · ${line.services.name}` : ''}
            </Text>
            <Text style={styles.caption}>
              {formatMoney(unitPrice)} each · {formatMoney(lineTotal)}
            </Text>
            {line.services?.description ? (
              <Text style={styles.caption}>{line.services.description}</Text>
            ) : null}
          </View>
        );
      })}
      {data.notes ? <Text style={styles.notes}>{data.notes}</Text> : null}
    </View>
  ) : null;

  const summaryCard = data ? (
    <View style={styles.card}>
      <View style={styles.summaryTop}>
        <Text style={[styles.status, stage === 'closed' && { color: colors.error }]}>
          {data.status.replaceAll('_', ' ')}
        </Text>
        <Text style={styles.price}>{formatMoney(data.total_price)}</Text>
      </View>
      <Text style={styles.when}>
        {formatDay(data.scheduled_start)} · {formatWindow(data.scheduled_start, data.scheduled_end)}
      </Text>
      {stage === 'done' ? (
        <View style={styles.summaryPay}>
          <Text style={styles.caption}>
            Payments recorded: {formatMoney(paidTotal)}
            {balance > 0 ? ` · Balance ${formatMoney(balance)}` : ' · Paid in full'}
          </Text>
        </View>
      ) : null}
    </View>
  ) : null;

  const crewRows = data?.job_assignments.map((assignment) => (
    <Text key={assignment.technician_id} style={styles.body}>
      {assignment.crew_role === 'lead' ? 'Lead' : 'Helper'} ·{' '}
      {assignment.technician_profiles?.display_name ?? 'Name not recorded'} ·{' '}
      {assignment.status.replaceAll('_', ' ')}
    </Text>
  ));

  const crewCard = data ? (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Crew</Text>
      {data.job_assignments.length ? (
        crewRows
      ) : (
        <Text style={styles.caption}>No crew assigned yet.</Text>
      )}
    </View>
  ) : null;

  const recordedCash = (
    <>
      {cashPayments.length ? (
        cashPayments.map((row, index) => (
          <View key={`cash-${index}`} style={styles.cashRow}>
            <Text style={styles.body}>{formatMoney(Number(row.amount))}</Text>
            <Text style={styles.caption}>{row.status}</Text>
          </View>
        ))
      ) : (
        <Text style={styles.caption}>No cash recorded on this job yet.</Text>
      )}
    </>
  );

  const detailsSection = data ? (
    <DetailsSection title="Details" subtitle="Crew, cash recorded, history">
      {stage !== 'working' ? (
        <>
          <Text style={styles.detailsLabel}>Crew</Text>
          {data.job_assignments.length ? (
            crewRows
          ) : (
            <Text style={styles.caption}>No crew assigned yet.</Text>
          )}
        </>
      ) : null}
      <Text style={styles.detailsLabel}>Cash recorded</Text>
      {recordedCash}
      <Text style={styles.detailsLabel}>History</Text>
      {data.booking_status_history.length === 0 ? (
        <Text style={styles.caption}>No transitions recorded yet.</Text>
      ) : (
        data.booking_status_history.map((row, index) => (
          <Text key={`${row.to_status}-${index}`} style={styles.caption}>
            {row.from_status ? `${row.from_status} → ` : ''}
            {row.to_status} · {formatDay(row.changed_at)}
          </Text>
        ))
      )}
    </DetailsSection>
  ) : null;

  const finishingView = data ? (
    <>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Finishing</Text>
        <Text style={styles.body}>Check the after photos, the hours and the cash before you finish.</Text>
      </View>
      <JobPhotos bookingId={data.id} kinds={['after']} />
      {hourly ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Billed hours</Text>
          <TextField
            label="Billed hours"
            value={hours}
            onChangeText={setHours}
            keyboardType="decimal-pad"
            placeholder="e.g. 2.5"
          />
        </View>
      ) : null}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Cash collected</Text>
        {recordedCash}
        <View style={styles.cashRow}>
          <Banknote size={16} color={colors.green700} />
          <Text style={styles.caption}>Record what the customer paid in cash.</Text>
        </View>
        <TextField
          label="Cash received"
          value={cash}
          onChangeText={setCash}
          keyboardType="decimal-pad"
          placeholder="e.g. 45000"
        />
        <Button
          label="Record cash"
          variant="secondary"
          onPress={recordCash}
          loading={cashMutation.isPending}
        />
      </View>
    </>
  ) : null;

  const workingView = data ? (
    <>
      {workCard}
      <JobChecklist bookingId={data.id} />
      <JobPhotos bookingId={data.id} />
      {crewCard}
      {customerCard}
      {detailsSection}
    </>
  ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to jobs"
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.back}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {data ? data.reference : 'Job'}
          </Text>
          {sectionNote ? (
            <Text style={styles.sectionNote} numberOfLines={1}>
              {sectionNote}
            </Text>
          ) : null}
        </View>
        <View style={styles.back} />
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Could not load this job</Text>
          <Text style={styles.errorBody}>{error.message}</Text>
        </View>
      ) : data && stage ? (
        <>
          <KeyboardScreen contentContainerStyle={styles.content}>
            <StageProgress stage={stage} />

            {stage === 'assigned' ? (
              <>
                {summaryCard}
                {whereCard}
                {customerCard}
                {workCard}
                {detailsSection}
              </>
            ) : null}

            {stage === 'on_the_way' ? (
              <>
                <SharingStatus
                  state={sharingState}
                  lastSentAt={lastSend?.at}
                  retrying={retrying}
                  onRetry={() => void retrySend()}
                  onStop={stopSharing}
                  onStart={() => void beginSharing()}
                  onOpenSettings={() => void Linking.openSettings()}
                />
                {whereCard}
                {customerCard}
                {workCard}
                {detailsSection}
              </>
            ) : null}

            {stage === 'working' ? (finishing ? finishingView : workingView) : null}

            {stage === 'done' ? (
              <>
                {summaryCard}
                {detailsSection}
              </>
            ) : null}

            {stage === 'closed' ? (
              <>
                {summaryCard}
                {detailsSection}
              </>
            ) : null}
          </KeyboardScreen>

          {mainLabel ? (
            <PrimaryActionBar
              label={mainLabel}
              onPress={onMainAction}
              loading={mainLoading}
              disabled={mainDisabled}
              helper={
                !online ? 'You are offline. Changes save on this device and sync later.' : null
              }
              secondary={
                stage === 'assigned' && canStartWithoutTravel ? (
                  <Button
                    label="Start work without travelling"
                    variant="secondary"
                    onPress={() => running.mutate({ action: 'start_job' })}
                    loading={running.isPending && running.variables?.action === 'start_job'}
                    disabled={running.isPending}
                  />
                ) : stage === 'on_the_way' ? (
                  <>
                    <ActionPill
                      label="Directions"
                      icon={<Navigation size={15} color={colors.green700} />}
                      onPress={openMap}
                    />
                  </>
                ) : stage === 'working' && finishing ? (
                  <Button
                    label="Back to the job"
                    variant="secondary"
                    onPress={() => setFinishing(false)}
                  />
                ) : null
              }
            />
          ) : null}
        </>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[3],
    paddingVertical: space[2],
  },
  headerCopy: { flex: 1, gap: 2, justifyContent: 'center' },
  sectionNote: { ...text.caption, color: colors.green700 },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { ...text.h3, flex: 1, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], gap: space[2] },
  content: { padding: space[4], gap: space[3], paddingBottom: space[10] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[2],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  summaryTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  summaryPay: { paddingTop: space[1] },
  status: { ...text.caption, color: colors.green700, textTransform: 'capitalize' },
  when: { ...text.h2 },
  price: { ...text.price },
  sectionTitle: { ...text.caption, color: colors.textMuted, textTransform: 'uppercase' },
  body: { ...text.body },
  bodyStrong: { ...text.bodyM },
  caption: { ...text.caption },
  detailsLabel: { ...text.caption, color: colors.green700, fontFamily: text.bodyM.fontFamily, marginTop: space[1] },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  link: { ...text.bodyM, color: colors.green500 },
  cashRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  line: { gap: 2 },
  notes: {
    ...text.body,
    backgroundColor: colors.bg,
    borderRadius: radius.input,
    padding: space[3],
    marginTop: space[1],
  },
  errorTitle: { ...text.h3 },
  errorBody: { ...text.caption, textAlign: 'center' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[1] },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.85 },
  pillText: { ...text.caption, color: colors.green700, fontFamily: text.bodyM.fontFamily },
});
