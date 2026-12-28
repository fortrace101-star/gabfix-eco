import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { isOfflineError, listPendingActions, queueAction } from '@/lib/action-queue';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, font, radius, shadow, space, text } from '@/theme';

type ChecklistItem = {
  item_id: string;
  label: string;
  kind: string;
  position: number;
  customer_visible: boolean;
  value: string | null;
  answered_at: string | null;
};

async function fetchChecklist(bookingId: string): Promise<ChecklistItem[]> {
  const { data, error } = await supabase.rpc('booking_checklist', { p_booking: bookingId });
  if (error) throw new Error(error.message);
  const items = (data ?? []) as ChecklistItem[];

  // Answers saved while offline stay on this device until the queue syncs.
  const pending = (await listPendingActions()).filter(
    (action) => action.kind === 'checklist' && action.params.booking_id === bookingId,
  );
  if (!pending.length) return items;
  const overlay = new Map(
    pending.flatMap((action) =>
      action.kind === 'checklist'
        ? [[action.params.item_id, action.params.value] as const]
        : [],
    ),
  );
  return items.map((item) =>
    overlay.has(item.item_id) ? { ...item, value: overlay.get(item.item_id) ?? item.value } : item,
  );
}

/** Trade checklist for the Working stage. Ticks and short answers save offline too. */
export function JobChecklist({ bookingId }: { bookingId: string }) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['job-checklist', bookingId], [bookingId]);
  const [localValues, setLocalValues] = useState<Record<string, string>>({});
  const [savedValues, setSavedValues] = useState<Record<string, string>>({});

  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => fetchChecklist(bookingId),
  });

  const save = useMutation({
    mutationFn: async ({ itemId, value }: { itemId: string; value: string }) => {
      const { error: saveError } = await supabase.from('job_checklist_answers').upsert({
        booking_id: bookingId,
        item_id: itemId,
        value,
        answered_by: profile?.id ?? '',
        answered_at: new Date().toISOString(),
      });
      if (saveError) throw new Error(saveError.message);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: async (mutationError, variables) => {
      if (isOfflineError(mutationError.message)) {
        await queueAction({
          kind: 'checklist',
          params: {
            booking_id: bookingId,
            item_id: variables.itemId,
            value: variables.value,
            answered_by: profile?.id ?? '',
          },
          label: 'Checklist answer',
        });
        return;
      }
      Alert.alert('Could not save the checklist', mutationError.message);
    },
  });

  const items = data ?? [];

  const valueFor = (item: ChecklistItem) => localValues[item.item_id] ?? item.value ?? '';

  const setValue = (item: ChecklistItem, value: string) => {
    setLocalValues((current) => ({ ...current, [item.item_id]: value }));
  };

  const submit = (item: ChecklistItem, value: string) => {
    if (value === (savedValues[item.item_id] ?? item.value ?? '')) return;
    setSavedValues((current) => ({ ...current, [item.item_id]: value }));
    setValue(item, value);
    save.mutate({ itemId: item.item_id, value });
  };

  const toggleCheck = (item: ChecklistItem) => {
    const next = valueFor(item) === 'yes' ? 'no' : 'yes';
    setValue(item, next);
    save.mutate({ itemId: item.item_id, value: next });
  };

  const answered = items.filter((item) => {
    const value = valueFor(item).trim();
    return item.kind === 'check' ? value === 'yes' || value === 'no' : value.length > 0;
  }).length;

  if (isLoading) {
    return (
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Checklist</Text>
        <ActivityIndicator color={colors.green500} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Checklist</Text>
        <Text style={styles.caption}>Could not load the checklist.</Text>
        <Text style={styles.caption}>{error.message}</Text>
      </View>
    );
  }

  if (!items.length) return null;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.sectionTitle}>Checklist</Text>
        <Text style={styles.caption}>
          {answered} of {items.length} done
        </Text>
      </View>

      {items.map((item) => {
        if (item.kind === 'text') {
          const value = valueFor(item);
          return (
            <View key={item.item_id} style={styles.field}>
              <Text style={styles.label}>{item.label}</Text>
              <TextInput
                accessibilityLabel={item.label}
                value={value}
                onChangeText={(next) => setValue(item, next)}
                onEndEditing={() => submit(item, value)}
                onSubmitEditing={() => submit(item, value)}
                placeholder="Type here"
                placeholderTextColor={colors.placeholder}
                style={styles.input}
              />
            </View>
          );
        }
        const ticked = valueFor(item) === 'yes';
        return (
          <Pressable
            key={item.item_id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: ticked }}
            accessibilityLabel={item.label}
            onPress={() => toggleCheck(item)}
            style={({ pressed }) => [styles.checkRow, pressed && styles.pressed]}>
            <View style={[styles.box, ticked && styles.boxOn]}>
              {ticked ? <Check size={16} color={colors.surface} strokeWidth={3} /> : null}
            </View>
            <Text style={styles.checkLabel}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[3],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  sectionTitle: { ...text.caption, color: colors.textMuted, textTransform: 'uppercase' },
  caption: { ...text.caption },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[1] },
  pressed: { opacity: 0.85 },
  box: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.green500, borderColor: colors.green500 },
  checkLabel: { ...text.body, flex: 1 },
  field: { gap: space[1] },
  label: { ...text.caption, color: colors.textMuted },
  input: {
    minHeight: 44,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: space[3],
    fontFamily: font.body,
    fontSize: 15,
    color: colors.text,
  },
});
