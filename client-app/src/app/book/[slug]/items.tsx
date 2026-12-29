import { router, useLocalSearchParams } from 'expo-router';
import { Minus, Plus, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { StepperHeader } from '@/components/booking/stepper-header';
import { SummaryBar } from '@/components/booking/summary-bar';
import { TopBar } from '@/components/ui/top-bar';
import { activeServiceItems } from '@/config/services';
import { useService } from '@/hooks/use-service';
import { hasApiBaseUrl } from '@/lib/config';
import { price, servicePricing as draftPricing } from '@/lib/pricing';
import { useDraftExit, useDraftGuard } from '@/lib/use-draft-exit';
import {
  getBookingDraft,
  patchDraft,
  setItems,
  startDraft,
  useBookingDraft,
} from '@/store/booking';
import { colors, radius, space, text } from '@/theme';
import { ugx } from '@/utils/format';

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
 * Size-based fixed pricing: the items step. Each active item has its own price,
 * duration and maximum quantity. The running total updates with each pick, and
 * the customer must pick at least one item to continue.
 */
export default function ItemsScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const draft = useBookingDraft();
  const service = useService(slug);
  const active = draft && draft.serviceSlug === slug ? draft : null;
  const items = activeServiceItems(service);
  const [counts, setCounts] = useState<Record<string, number>>(initialCounts);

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

  // Item selection now lives in Job Scope. Keep this route as a redirect for old links.
  useEffect(() => {
    if (!slug) return;
    if (hasApiBaseUrl && service === undefined) return;
    router.replace({ pathname: '/book/[slug]/scope', params: { slug } });
  }, [slug, service]);

  // Drop picks that no longer exist in the live catalogue (stale/deactivated options).
  useEffect(() => {
    if (items.length === 0) return;
    const allowed = new Set(items.map((item) => item.id));
    setCounts((current) => {
      let changed = false;
      const next: Record<string, number> = {};
      for (const [id, quantity] of Object.entries(current)) {
        if (allowed.has(id) && quantity > 0) next[id] = quantity;
        else changed = true;
      }
      if (changed) {
        const nextPicks = items
          .map((item) => ({ optionId: item.id, quantity: next[item.id] ?? 0 }))
          .filter((pick) => pick.quantity > 0);
        setItems(nextPicks);
      }
      return changed ? next : current;
    });
  }, [items]);

  const { requestExit, requestBack, sheet } = useDraftExit({ step: 'items' });
  const ready = useDraftGuard(slug);

  if (hasApiBaseUrl && service === undefined) return <View style={styles.screen} />;
  if (!ready || !active) return <View style={styles.screen} />;

  const invalidItem = items.find((item) => !Number.isInteger(item.maxQuantity) || item.maxQuantity <= 0);
  const picks = items
    .map((item) => ({ optionId: item.id, quantity: counts[item.id] ?? 0 }))
    .filter((pick) => pick.quantity > 0);
  const quote = price({ ...active, items: picks });
  const minutes = quote.minutes;
  const pickedCount = picks.reduce((sum, pick) => sum + pick.quantity, 0);
  const canContinue = picks.length > 0 && !invalidItem;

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
    router.push({ pathname: '/book/[slug]/add-ons', params: { slug } });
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
        contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <Text style={styles.title} maxFontSizeMultiplier={1.3}>
            {service?.itemsTitle?.trim() || 'Choose your items'}
          </Text>
          <Text style={styles.caption} maxFontSizeMultiplier={1.3}>
            Pick at least one. The total and visit length update as you choose.
          </Text>
          {invalidItem ? (
            <Text style={styles.rowDescription} maxFontSizeMultiplier={1.3}>
              This service's catalogue is not configured. Please contact support.
            </Text>
          ) : null}
        </View>

        {items
          .filter((item) => Number.isInteger(item.maxQuantity) && item.maxQuantity > 0)
          .map((item) => {
          const count = counts[item.id] ?? 0;
          const max = item.maxQuantity > 0 ? item.maxQuantity : 0;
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
                  {ugx(item.price)} · {item.durationMinutes} min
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
                  <Minus size={18} color={count <= 0 ? colors.textMuted : colors.text} strokeWidth={2} />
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
                  <Plus size={18} color={count >= max ? colors.textMuted : colors.text} strokeWidth={2} />
                </Pressable>
              </View>
            </View>
          );
        })}
      </ScrollView>

      <SummaryBar
        caption={
          invalidItem
            ? 'Catalogue configuration error'
            : canContinue
              ? `${pickedCount} item${pickedCount === 1 ? '' : 's'} · ${Math.round(minutes)} min`
              : 'Choose at least one item'
        }
        total={quote.total}
        actionLabel="Next"
        disabled={!canContinue}
        onPress={onNext}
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
  content: { padding: space[4], paddingBottom: space[8], gap: space[4] },
  intro: { gap: space[2] },
  title: { ...text.h2, color: colors.text },
  caption: { ...text.caption, color: colors.textMuted },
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
});
