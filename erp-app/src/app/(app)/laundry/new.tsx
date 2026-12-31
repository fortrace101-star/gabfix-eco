import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { formatMoney } from '@/lib/format';
import {
  createLaundryOrder,
  fetchLaundryOrder,
  fetchPriceList,
  updateLaundryOrder,
  type LaundryLineInput,
  type LaundryOrderDetail,
} from '@/lib/laundry';
import { useAuth } from '@/store/auth';
import { colors, font, radius, space, text } from '@/theme';

type DraftLine = LaundryLineInput & { key: string };

let lineKey = 0;
const newLine = (): DraftLine => ({
  key: `line-${lineKey++}`,
  description: '',
  quantity: 1,
  unit: 'item',
  unit_price: 0,
});

const isoDate = (date: Date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

const initialLines = (detail?: LaundryOrderDetail): DraftLine[] =>
  detail?.lines.length
    ? detail.lines.map((line) => ({
        key: `saved-${line.id}`,
        description: line.description,
        quantity: Number(line.quantity),
        unit: line.unit,
        unit_price: Number(line.unit_price),
      }))
    : [newLine()];

export default function NewLaundryOrderScreen() {
  const router = useRouter();
  const { role } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const editing = typeof params.id === 'string' && params.id.length > 0;

  const existing = useQuery({
    queryKey: ['laundry', 'order', params.id],
    queryFn: () => fetchLaundryOrder(params.id as string),
    enabled: editing,
  });

  if (role !== 'laundry_operator') {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.readOnly}>
          <Text style={styles.title}>Read-only</Text>
          <Text style={styles.caption}>Only the laundry operator can create or edit shop orders.</Text>
          <Button label="Back to laundry" onPress={() => router.back()} variant="secondary" />
        </View>
      </SafeAreaView>
    );
  }

  if (editing && existing.isLoading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.green500} style={{ marginTop: space[10] }} />
      </SafeAreaView>
    );
  }

  return (
    <OrderForm
      key={params.id ?? 'new'}
      orderId={params.id}
      editing={editing}
      initial={existing.data}
    />
  );
}

function OrderForm({
  orderId,
  editing,
  initial,
}: {
  orderId?: string;
  editing: boolean;
  initial?: LaundryOrderDetail;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [name, setName] = useState(initial?.order.walk_in_name ?? '');
  const [phone, setPhone] = useState(initial?.order.walk_in_phone ?? '');
  const [notes, setNotes] = useState(initial?.order.notes ?? '');
  const [date, setDate] = useState(
    initial?.order.promised_at ? isoDate(new Date(initial.order.promised_at)) : '',
  );
  const [time, setTime] = useState(() => {
    if (!initial?.order.promised_at) return '';
    const promised = new Date(initial.order.promised_at);
    return `${String(promised.getHours()).padStart(2, '0')}:${String(promised.getMinutes()).padStart(2, '0')}`;
  });
  const [weight, setWeight] = useState(
    initial?.order.weight_kg != null ? String(initial.order.weight_kg) : '',
  );
  const [pieces, setPieces] = useState(
    initial?.order.piece_count != null ? String(initial.order.piece_count) : '',
  );
  const [lines, setLines] = useState<DraftLine[]>(() => initialLines(initial));
  const [error, setError] = useState<string | null>(null);
  const appOrder = Boolean(initial?.order.booking_id);

  const prices = useQuery({ queryKey: ['laundry', 'prices'], queryFn: fetchPriceList });

  const total = appOrder
    ? Number(initial?.summary.total ?? 0)
    : lines.reduce(
        (sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unit_price) || 0),
        0,
      );

  const save = useMutation({
    mutationFn: async () => {
      if (!appOrder && !name.trim() && !phone.trim()) {
        throw new Error('Enter a walk-in name or phone number.');
      }
      const usable = lines.filter((line) => line.description.trim() && Number(line.quantity) > 0);
      if (!appOrder && !usable.length) throw new Error('Add at least one laundry item.');

      let promisedAt: string | null = null;
      if (date.trim() || time.trim()) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
          throw new Error('Promised date must be YYYY-MM-DD.');
        }
        if (!/^\d{2}:\d{2}$/.test(time.trim())) {
          throw new Error('Promised time must be HH:MM.');
        }
        promisedAt = new Date(`${date.trim()}T${time.trim()}:00`).toISOString();
      }

      const input = {
        id: editing ? orderId : undefined,
        customerId: appOrder ? (initial?.order.customer_id ?? null) : undefined,
        walkInName: appOrder ? null : name.trim() || null,
        walkInPhone: appOrder ? null : phone.trim() || null,
        notes: notes.trim() || null,
        promisedAt,
        weightKg: weight.trim() ? Number(weight) : null,
        pieceCount: pieces.trim() ? Number(pieces) : null,
        lines: appOrder
          ? null
          : usable.map(({ description, quantity, unit, unit_price }) => ({
              description: description.trim(),
              quantity: Number(quantity),
              unit,
              unit_price: Number(unit_price) || 0,
            })),
      };

      return editing ? updateLaundryOrder(input) : createLaundryOrder(input);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['laundry'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]);
      router.replace({ pathname: '/laundry/[id]', params: { id: result.id } });
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const quickDate = (days: number) => {
    const next = new Date();
    next.setDate(next.getDate() + days);
    setDate(isoDate(next));
    if (!time) setTime('17:00');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{editing ? 'Edit order' : 'New walk-in order'}</Text>
      </View>

      <KeyboardScreen contentContainerStyle={styles.scroll}>
        <Text style={styles.section}>Customer</Text>
        {appOrder ? (
          <View style={styles.customerBox}>
            <Text style={styles.customerName}>
              {initial?.summary.customer_name || 'App customer'}
            </Text>
            <Text style={styles.caption}>
              {initial?.summary.customer_phone || 'No phone number'}
            </Text>
            <Text style={styles.appOrderTag}>App order</Text>
          </View>
        ) : (
          <>
            <TextField
              label="Walk-in name"
              value={name}
              onChangeText={setName}
              placeholder="Customer name"
              autoCapitalize="words"
            />
            <TextField
              label="Phone"
              value={phone}
              onChangeText={setPhone}
              placeholder="07XX XXX XXX"
              keyboardType="phone-pad"
            />
          </>
        )}

        <Text style={styles.section}>Collection</Text>
        <View style={styles.quickRow}>
          <Pressable accessibilityRole="button" onPress={() => quickDate(0)} style={styles.quickChip}>
            <Text style={styles.quickChipText}>Today</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => quickDate(1)} style={styles.quickChip}>
            <Text style={styles.quickChipText}>Tomorrow</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setDate('');
              setTime('');
            }}
            style={styles.quickChip}>
            <Text style={styles.quickChipText}>Clear</Text>
          </Pressable>
        </View>
        <View style={styles.row}>
          <View style={styles.flex}>
            <TextField label="Promised date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
          </View>
          <View style={styles.flex}>
            <TextField label="Time" value={time} onChangeText={setTime} placeholder="HH:MM" />
          </View>
        </View>
        <View style={styles.row}>
          <View style={styles.flex}>
            <TextField label="Weight (kg)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="Optional" />
          </View>
          <View style={styles.flex}>
            <TextField label="Pieces" value={pieces} onChangeText={setPieces} keyboardType="number-pad" placeholder="Optional" />
          </View>
        </View>
        <TextField label="Notes" value={notes} onChangeText={setNotes} placeholder="Stains, special instructions" />

        <Text style={styles.section}>Items</Text>
        {appOrder ? (
          <View style={styles.customerBox}>
            <Text style={styles.caption}>
              Items come from the app booking and cannot be edited here.
            </Text>
            {lines
              .filter((line) => line.description.trim())
              .map((line) => (
                <View key={line.key} style={styles.readOnlyLine}>
                  <Text style={styles.customerName}>{line.description}</Text>
                  <Text style={styles.caption}>
                    {line.quantity} {line.unit === 'kg' ? 'kg' : 'item(s)'} ×{' '}
                    {formatMoney(line.unit_price)}
                  </Text>
                  <Text style={styles.lineAmount}>
                    {formatMoney((Number(line.quantity) || 0) * (Number(line.unit_price) || 0))}
                  </Text>
                </View>
              ))}
            {!lines.some((line) => line.description.trim()) ? (
              <Text style={styles.caption}>No items saved on this order.</Text>
            ) : null}
          </View>
        ) : (
          <>
        {prices.data?.filter((item) => item.active).length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.priceChips}>
            {prices.data
              .filter((item) => item.active)
              .map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() =>
                    setLines((current) => [
                      ...current.filter((line) => line.description.trim() || line.unit_price),
                      {
                        key: `price-${item.id}-${lineKey++}`,
                        description: item.name,
                        quantity: 1,
                        unit: item.unit as 'item' | 'kg',
                        unit_price: Number(item.unit_price),
                      },
                    ])
                  }
                  style={styles.priceChip}>
                  <Text style={styles.priceChipText}>
                    {item.name} · {formatMoney(item.unit_price)}
                    {item.unit === 'kg' ? '/kg' : ''}
                  </Text>
                </Pressable>
              ))}
          </ScrollView>
        ) : null}

        {lines.map((line, index) => (
          <View key={line.key} style={styles.lineCard}>
            <View style={styles.lineTop}>
              <TextInput
                accessibilityLabel={`Item ${index + 1} description`}
                value={line.description}
                onChangeText={(value) =>
                  setLines((current) => current.map((row) => (row.key === line.key ? { ...row, description: value } : row)))
                }
                placeholder="Item or service"
                placeholderTextColor={colors.placeholder}
                style={styles.lineDescription}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove item ${index + 1}`}
                onPress={() =>
                  setLines((current) =>
                    current.length === 1 ? [newLine()] : current.filter((row) => row.key !== line.key),
                  )
                }
                hitSlop={8}>
                <Trash2 size={18} color={colors.textMuted} />
              </Pressable>
            </View>
            <View style={styles.lineRow}>
              <TextInput
                accessibilityLabel={`Item ${index + 1} quantity`}
                value={String(line.quantity)}
                onChangeText={(value) =>
                  setLines((current) =>
                    current.map((row) => (row.key === line.key ? { ...row, quantity: Number(value) || 0 } : row)),
                  )
                }
                keyboardType="decimal-pad"
                style={styles.lineInput}
              />
              <View style={styles.unitToggle}>
                {(['item', 'kg'] as const).map((unit) => (
                  <Pressable
                    key={unit}
                    accessibilityRole="button"
                    accessibilityState={{ selected: line.unit === unit }}
                    onPress={() =>
                      setLines((current) => current.map((row) => (row.key === line.key ? { ...row, unit } : row)))
                    }
                    style={[styles.unitOption, line.unit === unit && styles.unitOptionOn]}>
                    <Text style={[styles.unitText, line.unit === unit && styles.unitTextOn]}>{unit}</Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                accessibilityLabel={`Item ${index + 1} unit price`}
                value={String(line.unit_price)}
                onChangeText={(value) =>
                  setLines((current) =>
                    current.map((row) => (row.key === line.key ? { ...row, unit_price: Number(value) || 0 } : row)),
                  )
                }
                keyboardType="decimal-pad"
                style={[styles.lineInput, styles.flex]}
              />
              <Text style={styles.lineAmount}>{formatMoney((Number(line.quantity) || 0) * (Number(line.unit_price) || 0))}</Text>
            </View>
          </View>
        ))}

        <Pressable
          accessibilityRole="button"
          onPress={() => setLines((current) => [...current, newLine()])}
          style={styles.addLine}>
          <Plus size={16} color={colors.green700} />
          <Text style={styles.addLineText}>Add another item</Text>
        </Pressable>
          </>
        )}

        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Order total</Text>
          <Text style={styles.totalValue}>{formatMoney(total)}</Text>
        </View>

        {error ? (
          <Pressable accessibilityRole="alert" onPress={() => setError(null)} style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
            <Text style={styles.errorHint}>Tap to dismiss</Text>
          </Pressable>
        ) : null}

        <Button
          label={editing ? 'Save changes' : 'Create order'}
          onPress={() => {
            setError(null);
            save.mutate();
          }}
          loading={save.isPending}
        />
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
  title: { ...text.h2 },
  scroll: { paddingHorizontal: space[4], paddingBottom: space[10], gap: space[3] },
  section: { ...text.h3, marginTop: space[2] },
  row: { flexDirection: 'row', gap: space[3] },
  flex: { flex: 1 },
  quickRow: { flexDirection: 'row', gap: space[2] },
  quickChip: {
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickChipText: { ...text.caption },
  priceChips: { gap: space[2], paddingVertical: space[1] },
  priceChip: {
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.pill,
    backgroundColor: colors.green50,
  },
  priceChipText: { ...text.caption, color: colors.green700 },
  lineCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.input,
    backgroundColor: colors.surface,
    padding: space[3],
    gap: space[2],
  },
  lineTop: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  lineDescription: {
    flex: 1,
    fontFamily: font.bodyMedium,
    fontSize: 15,
    color: colors.text,
    paddingVertical: 2,
  },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  lineInput: {
    minWidth: 52,
    height: 38,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space[2],
    fontFamily: font.body,
    fontSize: 14,
    color: colors.text,
    textAlign: 'right',
  },
  unitToggle: { flexDirection: 'row', borderRadius: radius.pill, backgroundColor: colors.bg, padding: 2 },
  unitOption: { paddingHorizontal: space[2], paddingVertical: 4, borderRadius: radius.pill },
  unitOptionOn: { backgroundColor: colors.yellow500 },
  unitText: { ...text.caption, fontSize: 11 },
  unitTextOn: { color: colors.green900, fontFamily: font.bodySemi },
  lineAmount: { ...text.caption, minWidth: 76, textAlign: 'right', color: colors.green700 },
  addLine: { flexDirection: 'row', alignItems: 'center', gap: space[1], paddingVertical: space[2] },
  addLineText: { ...text.bodyM, color: colors.green700 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: space[3],
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  totalLabel: { ...text.h3 },
  totalValue: { ...text.price },
  caption: { ...text.caption },
  customerBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.input,
    backgroundColor: colors.surface,
    padding: space[3],
    gap: space[1],
  },
  customerName: { ...text.bodyM, fontFamily: font.bodySemi },
  appOrderTag: { ...text.caption, color: colors.green700, fontFamily: font.bodySemi },
  readOnlyLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  errorBox: {
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.errorBg,
    borderRadius: radius.input,
    padding: space[3],
    gap: 2,
  },
  errorText: { ...text.body, color: colors.error },
  errorHint: { ...text.caption },
  readOnly: { flex: 1, justifyContent: 'center', padding: space[6], gap: space[3] },
});
