import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ArrowLeft, Play, Plus, Square } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import {
  createMachine,
  fetchMachines,
  fetchOpenMachineLogs,
  serviceDue,
  startMachine,
  stopMachine,
  type Machine,
} from '@/lib/laundry';
import { useAuth } from '@/store/auth';
import { colors, font, radius, shadow, space, text } from '@/theme';

const STATUS_STYLES: Record<string, { bg: string; fg: string; label: string }> = {
  available: { bg: colors.green50, fg: colors.green700, label: 'Available' },
  in_use: { bg: colors.yellow50, fg: colors.yellow800, label: 'In use' },
  maintenance: { bg: colors.warningBg, fg: colors.warning, label: 'Maintenance' },
  out_of_service: { bg: colors.errorBg, fg: colors.error, label: 'Out of service' },
};

export default function LaundryMachinesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { role, profile } = useAuth();
  const canWrite = role === 'laundry_operator';

  const [name, setName] = useState('');
  const [type, setType] = useState('');
  const [error, setError] = useState<string | null>(null);

  const machines = useQuery({ queryKey: ['laundry', 'machines'], queryFn: fetchMachines });
  const logs = useQuery({ queryKey: ['laundry', 'machine-logs'], queryFn: fetchOpenMachineLogs });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['laundry', 'machines'] }),
      queryClient.invalidateQueries({ queryKey: ['laundry', 'machine-logs'] }),
    ]);
  };

  const start = useMutation({
    mutationFn: (machine: Machine) => {
      if (!profile) throw new Error('Sign in again to run a machine.');
      return startMachine(machine.id, profile.id);
    },
    onSuccess: refresh,
    onError: (mutationError) => setError(mutationError.message),
  });

  const stop = useMutation({
    mutationFn: ({ machine, logId }: { machine: Machine; logId: string }) => stopMachine(machine.id, logId),
    onSuccess: refresh,
    onError: (mutationError) => setError(mutationError.message),
  });

  const add = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error('Enter a machine name.');
      await createMachine(name, type);
    },
    onSuccess: async () => {
      setName('');
      setType('');
      await refresh();
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const openLog = (machineId: string) => logs.data?.find((log) => log.equipment_id === machineId);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <View style={styles.headerBody}>
          <Text style={styles.headerTitle}>Machines</Text>
          <Text style={styles.caption}>Washers, dryers and service status</Text>
        </View>
      </View>

      <KeyboardScreen contentContainerStyle={styles.scroll}>
        {canWrite ? (
          <View style={styles.formCard}>
            <Text style={styles.cardTitle}>Add machine</Text>
            <View style={styles.row}>
              <TextInput
                accessibilityLabel="Machine name"
                value={name}
                onChangeText={setName}
                placeholder="e.g. Washer 2"
                placeholderTextColor={colors.placeholder}
                style={[styles.input, styles.flex]}
              />
              <TextInput
                accessibilityLabel="Machine type"
                value={type}
                onChangeText={setType}
                placeholder="Type"
                placeholderTextColor={colors.placeholder}
                style={[styles.input, styles.flex]}
              />
            </View>
            <Button
              label="Add machine"
              variant="secondary"
              onPress={() => {
                setError(null);
                add.mutate();
              }}
              loading={add.isPending}
            />
          </View>
        ) : (
          <Text style={styles.readOnly}>Read-only. Only the laundry operator can run machines.</Text>
        )}

        {machines.isLoading ? (
          <ActivityIndicator color={colors.green500} />
        ) : machines.error ? (
          <Text style={styles.caption}>{machines.error.message}</Text>
        ) : !(machines.data ?? []).length ? (
          <Text style={styles.caption}>No machines recorded yet.</Text>
        ) : (
          (machines.data ?? []).map((machine) => {
            const chip = STATUS_STYLES[machine.status] ?? STATUS_STYLES.available;
            const log = openLog(machine.id);
            return (
              <View key={machine.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={styles.itemBody}>
                    <Text style={styles.bodyText}>{machine.name}</Text>
                    <Text style={styles.caption}>
                      {[machine.type, machine.location].filter(Boolean).join(' · ') || 'No type recorded'}
                    </Text>
                  </View>
                  <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                    <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
                  </View>
                </View>

                <Text style={[styles.caption, serviceDue(machine) && styles.serviceDue]}>
                  {machine.last_service_date
                    ? `Last serviced ${new Date(machine.last_service_date).toLocaleDateString('en-GB')}`
                    : 'No service date recorded'}
                  {serviceDue(machine) ? ' · service due' : ''}
                </Text>

                {canWrite ? (
                  log ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => stop.mutate({ machine, logId: log.id })}
                      style={styles.stopButton}>
                      <Square size={15} color={colors.surface} />
                      <Text style={styles.stopText}>Stop machine</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => start.mutate(machine)}
                      style={styles.startButton}>
                      <Play size={15} color={colors.green900} />
                      <Text style={styles.startText}>Start machine</Text>
                    </Pressable>
                  )
                ) : null}
              </View>
            );
          })
        )}

        {error ? (
          <Pressable accessibilityRole="alert" onPress={() => setError(null)} style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </Pressable>
        ) : null}

        <View style={styles.hintRow}>
          <Plus size={15} color={colors.textMuted} />
          <Text style={styles.caption}>Machine runs never touch order totals or payments.</Text>
        </View>
      </KeyboardScreen>
    </SafeAreaView>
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
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[4],
    gap: space[3],
    ...shadow.card,
  },
  cardTitle: { ...text.h3 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[4],
    gap: space[2],
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  itemBody: { flex: 1, gap: 1 },
  bodyText: { ...text.bodyM },
  caption: { ...text.caption },
  chip: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  chipText: { ...text.caption, fontSize: 11, fontFamily: font.bodySemi },
  serviceDue: { color: colors.warning },
  row: { flexDirection: 'row', gap: space[2] },
  flex: { flex: 1 },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.input,
    paddingHorizontal: space[3],
    fontFamily: font.body,
    fontSize: 14,
    color: colors.text,
  },
  startButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[1],
    backgroundColor: colors.yellow500,
    borderRadius: radius.pill,
    paddingVertical: space[2],
    marginTop: space[1],
  },
  startText: { ...text.bodyM, color: colors.green900, fontFamily: font.bodySemi },
  stopButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[1],
    backgroundColor: colors.green500,
    borderRadius: radius.pill,
    paddingVertical: space[2],
    marginTop: space[1],
  },
  stopText: { ...text.bodyM, color: colors.surface, fontFamily: font.bodySemi },
  errorBox: {
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.errorBg,
    borderRadius: radius.input,
    padding: space[3],
  },
  errorText: { ...text.body, color: colors.error },
  readOnly: { ...text.caption, paddingVertical: space[2] },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
