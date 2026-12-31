import { router, useLocalSearchParams } from 'expo-router';
import { Minus, Plus, Search, X } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { StepperHeader } from '@/components/booking/stepper-header';
import { SummaryBar } from '@/components/booking/summary-bar';
import { SummarySheet } from '@/components/booking/summary-sheet';
import { TopBar } from '@/components/ui/top-bar';
import { activeServiceItems } from '@/config/services';
import { useService } from '@/hooks/use-service';
import { isPickupService } from '@/lib/booking-stages';
import { hasApiBaseUrl } from '@/lib/config';
import { price, servicePricing as draftPricing } from '@/lib/pricing';
import { useDraftExit, useDraftGuard } from '@/lib/use-draft-exit';
import {
  getBookingDraft,
  patchDetails,
  patchDraft,
  setItems,
  startDraft,
  useBookingDraft,
} from '@/store/booking';
import { colors, font, radius, space, text } from '@/theme';
import { hasAmount, ugx } from '@/utils/format';

/** Picked counts read from the saved draft, so a resumed draft shows its picks. */
const initialCounts = (): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const choice of getBookingDraft()?.items ?? []) {
    if (choice && typeof choice.optionId === 'string' && choice.quantity > 0) {
      counts[choice.optionId] = choice.quantity;
    }
  }
  return counts;
};

/**
 * Pickup basket screen. Pickup services (Laundry) pick items with steppers, choose
 * express and add a care note here, then go straight to schedule, location and review.
 * Other services keep the old route and move to Job Scope.
 */
export default function ItemsScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const draft = useBookingDraft();
  const service = useService(slug);
  const active = draft && draft.serviceSlug === slug ? draft : null;
  const pickup = isPickupService(service);
  const items = activeServiceItems(service);
  const [counts, setCounts] = useState<Record<string, number>>(initialCounts);
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);

  // A new service starts a fresh draft; returning to the same service keeps the edits.
  useEffect(() => {
    if (!slug || !service) return;
    const current = getBookingDraft();
    if (!current || current.serviceSlug !== slug) {
      startDraft(slug, draftPricing(service));
      return;
    }
    const livePricing = draftPricing(service);
    if (JSON.stringify(livePricing) !== JSON.stringify(current.pricing)) {
      patchDraft({ pricing: livePricing });
    }
  }, [slug, service]);

  // Other services keep item selection in Job Scope.
  useEffect(() => {
    if (!slug || !service) return;
    if (!isPickupService(service)) {
      router.replace({ pathname: '/book/[slug]/scope', params: { slug } });
    }
  }, [slug, service]);

  const groups = useMemo(() => {
    const byGroup = new Map<string, typeof items>();
    for (const item of items) {
      const group = item.group?.trim() || 'Items';
      const list = byGroup.get(group) ?? [];
      list.push(item);
      byGroup.set(group, list);
    }
    return [...byGroup.entries()].map(([id, groupItems]) => ({ id, items: groupItems }));
  }, [items]);

  const term = search.trim().toLowerCase();
  const visibleItems = useMemo(() => {
    if (term) {
      return items.filter((item) =>
        `${item.name} ${item.description ?? ''} ${item.group ?? ''}`.toLowerCase().includes(term),
      );
    }
    if (groups.length === 0) return items;
    const groupId = selectedGroup && groups.some((group) => group.id === selectedGroup)
      ? selectedGroup
      : groups[0]!.id;
    return groups.find((group) => group.id === groupId)?.items ?? items;
  }, [groups, items, selectedGroup, term]);

  const { requestExit, requestBack, sheet } = useDraftExit({ step: 'items' });
  const ready = useDraftGuard(slug, { entry: true });

  if (hasApiBaseUrl && service === undefined) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator color={colors.green500} />
        <Text style={styles.caption} maxFontSizeMultiplier={1.3}>
          Loading items and prices…
        </Text>
      </View>
    );
  }
  if (!pickup) return <View style={styles.screen} />;
  if (!ready || !active) return <View style={styles.screen} />;

  const invalidItem = items.find((item) => !Number.isInteger(item.maxQuantity) || item.maxQuantity <= 0);
  const picks = items
    .map((item) => ({ optionId: item.id, quantity: counts[item.id] ?? 0 }))
    .filter((pick) => pick.quantity > 0);
  const quote = price({ ...active, items: picks });
  const pickedCount = picks.reduce((sum, pick) => sum + pick.quantity, 0);
  const canContinue = picks.length > 0 && !invalidItem;
  const expressPercent = Number(service?.expressPercent ?? 0);
  const expressOn = active.details.express === true;

  const change = (itemId: string, next: number, max: number) => {
    const quantity = Math.max(0, Math.min(max, Math.floor(next)));
    const updated = { ...counts, [itemId]: quantity };
    setCounts(updated);
    const nextPicks = items
      .map((item) => ({ optionId: item.id, quantity: updated[item.id] ?? 0 }))
      .filter((pick) => pick.quantity > 0);
    setItems(nextPicks);
  };

  const onNext = () => {
    if (!canContinue) return;
    setItems(picks);
    router.push({ pathname: '/book/[slug]/schedule', params: { slug } });
  };

  return (
    <View style={styles.screen}>
      <TopBar
        title={service?.name ?? 'Choose items'}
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
      <StepperHeader current={0} />
      {sheet}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <View style={styles.intro}>
          <Text style={styles.title} maxFontSizeMultiplier={1.3}>
            {service?.itemsTitle?.trim() || 'Choose your items'}
          </Text>
          <Text style={styles.caption} maxFontSizeMultiplier={1.3}>
            Free pickup and delivery in Kampala. Pick at least one item to continue.
          </Text>
          {invalidItem ? (
            <Text style={styles.errorText} maxFontSizeMultiplier={1.3}>
              This service&apos;s catalogue is not configured. Please contact support.
            </Text>
          ) : null}
        </View>

        <View style={styles.searchRow}>
          <Search size={17} color={colors.textMuted} strokeWidth={2} />
          <TextInput
            accessibilityLabel="Search laundry items"
            value={search}
            onChangeText={setSearch}
            placeholder="Search items or groups"
            placeholderTextColor={colors.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.searchInput}
          />
          {search ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={() => setSearch('')}>
              <X size={16} color={colors.textMuted} strokeWidth={2} />
            </Pressable>
          ) : null}
        </View>

        {groups.length > 0 && !term ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabs}>
            {groups.map((group) => {
              const selected =
                (selectedGroup && groups.some((entry) => entry.id === selectedGroup)
                  ? selectedGroup
                  : groups[0]!.id) === group.id;
              return (
                <Pressable
                  key={group.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setSelectedGroup(group.id)}
                  style={[styles.tab, selected && styles.tabOn]}>
                  <Text
                    style={[styles.tabText, selected && styles.tabTextOn]}
                    maxFontSizeMultiplier={1.2}>
                    {group.id}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {visibleItems.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText} maxFontSizeMultiplier={1.3}>
              {term ? 'No items match your search.' : 'No items are available yet.'}
            </Text>
          </View>
        ) : (
          <View style={styles.itemList}>
            {visibleItems
              .filter((item) => Number.isInteger(item.maxQuantity) && item.maxQuantity > 0)
              .map((item) => {
                const count = counts[item.id] ?? 0;
                const max = item.maxQuantity;
                return (
                  <View key={item.id} style={styles.row}>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowName} maxFontSizeMultiplier={1.3}>
                        {item.name}
                      </Text>
                      {item.description ? (
                        <Text style={styles.rowDescription} maxFontSizeMultiplier={1.3}>
                          {item.description}
                        </Text>
                      ) : null}
                      <Text style={styles.rowMeta} maxFontSizeMultiplier={1.3}>
                        {[hasAmount(item.price) ? ugx(item.price) : null, item.group || null]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    <View style={styles.counter}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove one ${item.name}`}
                        accessibilityState={{ disabled: count <= 0 }}
                        disabled={count <= 0}
                        hitSlop={6}
                        onPress={() => change(item.id, count - 1, max)}
                        style={[styles.stepButton, count <= 0 && styles.stepButtonOff]}>
                        <Minus
                          size={18}
                          color={count <= 0 ? colors.textMuted : colors.text}
                          strokeWidth={2}
                        />
                      </Pressable>
                      <Text style={styles.count} maxFontSizeMultiplier={1.2}>
                        {count}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Add one ${item.name}`}
                        accessibilityState={{ disabled: count >= max }}
                        disabled={count >= max}
                        hitSlop={6}
                        onPress={() => change(item.id, count + 1, max)}
                        style={[styles.stepButton, count >= max && styles.stepButtonOff]}>
                        <Plus
                          size={18}
                          color={count >= max ? colors.textMuted : colors.text}
                          strokeWidth={2}
                        />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
          </View>
        )}

        {expressPercent > 0 ? (
          <View style={styles.expressCard}>
            <View style={styles.expressBody}>
              <Text style={styles.expressTitle} maxFontSizeMultiplier={1.3}>
                Express same day (+{expressPercent}%)
              </Text>
              <Text style={styles.caption} maxFontSizeMultiplier={1.3}>
                Pay {expressPercent}% extra and get it back the same day.
              </Text>
            </View>
            <Switch
              accessibilityLabel={`Express same day plus ${expressPercent} percent`}
              value={expressOn}
              onValueChange={(value) => patchDetails({ express: value })}
              trackColor={{ false: colors.border, true: colors.green500 }}
              thumbColor={colors.surface}
            />
          </View>
        ) : null}

        <View style={styles.noteGroup}>
          <Text style={styles.noteLabel} maxFontSizeMultiplier={1.3}>
            Stains or special care <Text style={styles.optional}>(optional)</Text>
          </Text>
          <TextInput
            accessibilityLabel="Stains or special care"
            value={active.notes ?? ''}
            onChangeText={(value) => patchDraft({ notes: value })}
            placeholder="Tell us about stains, delicates or special care."
            placeholderTextColor={colors.placeholder}
            multiline
            maxLength={300}
            textAlignVertical="top"
            style={styles.noteInput}
          />
        </View>
      </ScrollView>

      <SummaryBar
        caption={
          invalidItem
            ? 'Catalogue configuration error'
            : canContinue
              ? `${pickedCount} item${pickedCount === 1 ? '' : 's'} · pickup ${Math.round(quote.minutes)} min`
              : 'Choose at least one item'
        }
        total={quote.total}
        actionLabel="Next"
        disabled={!canContinue}
        onPress={onNext}
        onDetailsPress={() => setSummaryOpen(true)}
      />

      <SummarySheet
        draft={{ ...active, items: picks }}
        onClose={() => setSummaryOpen(false)}
        serviceName={service?.name}
        visible={summaryOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center', gap: space[2] },
  close: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  content: { padding: space[4], paddingBottom: space[10], gap: space[4] },
  intro: { gap: space[2] },
  title: { ...text.h2, color: colors.text },
  caption: { ...text.caption, color: colors.textMuted },
  errorText: { ...text.caption, color: colors.error },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 46,
    paddingHorizontal: space[3],
    borderRadius: radius.input,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    fontFamily: font.body,
    fontSize: 15,
    color: colors.text,
    paddingVertical: 0,
  },
  tabs: { gap: space[2], paddingVertical: 2 },
  tab: {
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tabOn: { backgroundColor: colors.green500, borderColor: colors.green500 },
  tabText: { ...text.caption, fontFamily: font.bodySemi, color: colors.green700 },
  tabTextOn: { color: colors.surface },
  empty: {
    paddingVertical: space[6],
    alignItems: 'center',
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  emptyText: { ...text.body, color: colors.textMuted },
  itemList: { gap: space[2] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[4],
  },
  rowBody: { flex: 1, gap: 2 },
  rowName: { ...text.h3, color: colors.text },
  rowDescription: { ...text.caption, color: colors.textMuted },
  rowMeta: { ...text.caption, color: colors.green700 },
  counter: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  stepButton: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  stepButtonOff: { opacity: 0.4 },
  count: { ...text.body, color: colors.text, minWidth: 22, textAlign: 'center' },
  expressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[4],
  },
  expressBody: { flex: 1, gap: 2 },
  expressTitle: { ...text.bodyM, fontFamily: font.bodySemi, color: colors.text },
  noteGroup: { gap: space[2] },
  noteLabel: { ...text.h3, color: colors.text },
  optional: { ...text.caption, color: colors.textMuted, fontFamily: font.body },
  noteInput: {
    minHeight: 96,
    borderRadius: radius.input,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: space[3],
    fontFamily: font.body,
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
  },
});
