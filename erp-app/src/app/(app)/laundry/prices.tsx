import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ArrowLeft, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { formatMoney } from '@/lib/format';
import { deletePriceItem, fetchPriceList, savePriceItem, type PriceItem } from '@/lib/laundry';
import { useAuth } from '@/store/auth';
import { colors, font, radius, shadow, space, text } from '@/theme';

export default function LaundryPricesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { role } = useAuth();
  const canWrite = role === 'laundry_operator';

  const [editing, setEditing] = useState<PriceItem | null>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<'item' | 'kg'>('item');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  const prices = useQuery({ queryKey: ['laundry', 'prices'], queryFn: fetchPriceList });

  const reset = () => {
    setEditing(null);
    setName('');
    setUnit('item');
    setPrice('');
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error('Enter an item name.');
      const value = Number(price);
      if (!Number.isFinite(value) || value < 0) throw new Error('Enter a valid price.');
      const rows = prices.data ?? [];
      const nextSort = rows.length ? Math.max(...rows.map((row) => row.sort_order)) + 10 : 10;
      await savePriceItem({
        id: editing?.id,
        name,
        unit,
        unit_price: value,
        active: editing?.active ?? true,
        sort_order: editing?.sort_order ?? nextSort,
      });
    },
    onSuccess: async () => {
      reset();
      await queryClient.invalidateQueries({ queryKey: ['laundry', 'prices'] });
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const toggleActive = useMutation({
    mutationFn: (item: PriceItem) =>
      savePriceItem({
        id: item.id,
        name: item.name,
        unit: item.unit as 'item' | 'kg',
        unit_price: Number(item.unit_price),
        active: !item.active,
        sort_order: item.sort_order,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['laundry', 'prices'] });
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deletePriceItem(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['laundry', 'prices'] });
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const confirmDelete = (item: PriceItem) => {
    Alert.alert('Remove price?', `${item.name} will no longer appear when building orders.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(item.id) },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <View style={styles.headerBody}>
          <Text style={styles.headerTitle}>Price list</Text>
          <Text style={styles.caption}>Shop items used to build new orders</Text>
        </View>
      </View>

      <KeyboardScreen contentContainerStyle={styles.scroll}>
        {canWrite ? (
          <View style={styles.formCard}>
            <Text style={styles.cardTitle}>{editing ? 'Edit item' : 'Add item'}</Text>
            <TextInput
              accessibilityLabel="Item name"
              value={name}
              onChangeText={setName}
              placeholder="e.g. Shirt"
              placeholderTextColor={colors.placeholder}
              style={styles.input}
            />
            <View style={styles.row}>
              <View style={styles.unitToggle}>
                {(['item', 'kg'] as const).map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: unit === value }}
                    onPress={() => setUnit(value)}
                    style={[styles.unitOption, unit === value && styles.unitOptionOn]}>
                    <Text style={[styles.unitText, unit === value && styles.unitTextOn]}>
                      {value === 'item' ? 'Per item' : 'Per kg'}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                accessibilityLabel="Unit price"
                value={price}
                onChangeText={setPrice}
                keyboardType="decimal-pad"
                placeholder="Price"
                placeholderTextColor={colors.placeholder}
                style={[styles.input, styles.flex]}
              />
            </View>
            <View style={styles.row}>
              <View style={styles.flex}>
                <Button
                  label={editing ? 'Save item' : 'Add to list'}
                  onPress={() => {
                    setError(null);
                    save.mutate();
                  }}
                  loading={save.isPending}
                />
              </View>
              {editing ? <Button label="Cancel" variant="secondary" onPress={reset} /> : null}
            </View>
          </View>
        ) : (
          <Text style={styles.readOnly}>Read-only. Only the laundry operator can change prices.</Text>
        )}

        {prices.isLoading ? (
          <ActivityIndicator color={colors.green500} />
        ) : prices.error ? (
          <Text style={styles.caption}>{prices.error.message}</Text>
        ) : (
          (prices.data ?? []).map((item) => (
            <View key={item.id} style={[styles.itemCard, !item.active && styles.itemCardInactive]}>
              <View style={styles.itemBody}>
                <Text style={styles.bodyText}>{item.name}</Text>
                <Text style={styles.caption}>
                  {formatMoney(item.unit_price)}
                  {item.unit === 'kg' ? ' per kg' : ' per item'}
                  {item.active ? '' : ' · hidden'}
                </Text>
              </View>
              {canWrite ? (
                <View style={styles.itemActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${item.active ? 'Hide' : 'Show'} ${item.name}`}
                    onPress={() => toggleActive.mutate(item)}
                    style={styles.smallButton}>
                    <Text style={styles.smallButtonText}>{item.active ? 'Hide' : 'Show'}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${item.name}`}
                    onPress={() => {
                      setEditing(item);
                      setName(item.name);
                      setUnit(item.unit as 'item' | 'kg');
                      setPrice(String(item.unit_price));
                    }}
                    style={styles.smallButton}>
                    <Text style={styles.smallButtonText}>Edit</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${item.name}`}
                    onPress={() => confirmDelete(item)}
                    hitSlop={6}>
                    <Trash2 size={17} color={colors.textMuted} />
                  </Pressable>
                </View>
              ) : null}
            </View>
          ))
        )}

        {error ? (
          <Pressable accessibilityRole="alert" onPress={() => setError(null)} style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </Pressable>
        ) : null}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  flex: { flex: 1 },
  unitToggle: { flexDirection: 'row', backgroundColor: colors.bg, borderRadius: radius.pill, padding: 2 },
  unitOption: { paddingHorizontal: space[3], paddingVertical: space[2], borderRadius: radius.pill },
  unitOptionOn: { backgroundColor: colors.yellow500 },
  unitText: { ...text.caption },
  unitTextOn: { color: colors.green900, fontFamily: font.bodySemi },
  bodyText: { ...text.bodyM },
  caption: { ...text.caption },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    backgroundColor: colors.surface,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[3],
  },
  itemCardInactive: { opacity: 0.6 },
  itemBody: { flex: 1, gap: 1 },
  itemActions: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  smallButton: {
    paddingHorizontal: space[2],
    paddingVertical: space[1],
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
  },
  smallButtonText: { ...text.caption, color: colors.green700 },
  errorBox: {
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.errorBg,
    borderRadius: radius.input,
    padding: space[3],
  },
  errorText: { ...text.body, color: colors.error },
  readOnly: { ...text.caption, paddingVertical: space[2] },
});
