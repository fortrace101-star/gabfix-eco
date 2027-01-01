import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { addOns } from '@/config/add-ons';
import { frequencyLabels } from '@/config/pricing';
import { addOnPrice, itemLines, price, type PriceableDraft } from '@/lib/pricing';
import { colors, font, space, text } from '@/theme';
import { hasAmount, ugx } from '@/utils/format';

type Props = {
  visible: boolean;
  onClose: () => void;
  serviceName?: string;
  draft: PriceableDraft | null;
  scheduleLabel?: string;
  locationLabel?: string;
};

const frequencyLabel = (frequency: PriceableDraft['details']['frequency']): string =>
  frequency === 'once' ? 'One time' : frequencyLabels[frequency];

/** Order-flow price breakdown (S1 11.5 shared bottom sheet). */
export function SummarySheet({
  visible,
  onClose,
  serviceName,
  draft,
  scheduleLabel,
  locationLabel,
}: Props) {
  const quote = draft ? price(draft) : null;
  const chosenAddOns = draft ? addOns.filter((item) => draft.addOns.includes(item.id)) : [];
  const pickedItems = draft ? itemLines(draft) : [];
  const itemBased = (draft?.pricing?.items?.length ?? 0) > 0;
  // D6: the customer sees a rate or a quote, never the internal hours/crew plan.
  const quoteOnly = draft?.pricing?.mode !== 'fixed';
  const hourly = draft?.pricing?.mode === 'hourly';
  const displayRate = draft?.pricing?.hourlyPrice;
  const pickup = draft?.pricing?.bookingMode === 'pickup';
  const expressPercent = pickup ? (draft?.pricing?.expressPercent ?? 0) : 0;
  const express =
    draft && pickup && draft.details.express === true && expressPercent > 0
      ? Math.round((pickedItems.reduce((sum, line) => sum + line.amount, 0) * expressPercent) / 100)
      : 0;

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onClose}
      title="Price breakdown"
      subtitle={serviceName ?? 'Your booking'}
      maxHeightRatio={0.8}
      contentContainerStyle={styles.content}>
      {quote && draft ? (
        <>
          <View style={styles.context}>
            <Text style={styles.contextText} maxFontSizeMultiplier={1.3}>
              {itemBased
                ? `${pickedItems.reduce((sum, line) => sum + line.quantity, 0)} item${
                    pickedItems.reduce((sum, line) => sum + line.quantity, 0) === 1 ? '' : 's'
                  } · ${pickup ? 'Pickup' : ''} ${Math.round(quote.minutes)} min`
                : `${frequencyLabel(draft.details.frequency)}${quoteOnly
                    ? ` · ${hourly ? 'Hourly rate' : 'Quote after review'}`
                    : ` · ${draft.details.hours} h · ${draft.details.cleaners} cleaner${
                        draft.details.cleaners === 1 ? '' : 's'
                      }`}`}
            </Text>
            {scheduleLabel ? (
              <Text style={styles.contextText} maxFontSizeMultiplier={1.3}>
                {scheduleLabel}
              </Text>
            ) : null}
            {locationLabel ? (
              <Text style={styles.contextText} maxFontSizeMultiplier={1.3} numberOfLines={1}>
                {locationLabel}
              </Text>
            ) : null}
          </View>

          {quoteOnly ? (
            <>
              <View style={styles.rows}>
                <Row
                  label={hourly ? 'Hourly rate' : 'Pricing'}
                  value={
                    hourly
                      ? displayRate
                        ? `${ugx(displayRate)}/hr`
                        : 'Hourly rate'
                      : 'Quoted after review'
                  }
                />
                {hourly && displayRate ? (
                  <Row
                    label="Crew and time"
                    value={`${draft?.details.cleaners ?? 0} cleaner${(draft?.details.cleaners ?? 0) === 1 ? '' : 's'} · ${draft?.details.hours ?? 0} hr${(draft?.details.hours ?? 0) === 1 ? '' : 's'}`}
                  />
                ) : null}
              </View>

              <View style={styles.totalRow}>
                <Text style={styles.totalLabel} maxFontSizeMultiplier={1.3}>
                  {hourly && displayRate ? 'Estimated total' : 'Total'}
                </Text>
                <Text style={styles.totalValue} maxFontSizeMultiplier={1.2}>
                  {hourly && displayRate && quote ? ugx(quote.total) : hourly ? 'Quoted after review' : 'Custom quote'}
                </Text>
              </View>

              <Text style={styles.note} maxFontSizeMultiplier={1.3}>
                {hourly && displayRate
                  ? 'Nothing is due today. Gabfix confirms the final price in your quote.'
                  : 'Nothing is due today. Gabfix plans the crew and hours and confirms the final price in your quote.'}
              </Text>
            </>
          ) : (
            <>
              <View style={styles.rows}>
                {itemBased ? (
                  pickedItems
                    .filter((line) => hasAmount(line.amount))
                    .map((line) => (
                      <Row
                        key={line.id}
                        label={`${line.name} × ${line.quantity}`}
                        value={ugx(line.amount)}
                      />
                    ))
                ) : (
                  <></>
                )}
                {express > 0 ? (
                  <Row
                    label={`Express same day (+${expressPercent}%)`}
                    value={ugx(express)}
                  />
                ) : null}
                {(!itemBased || pickedItems.length === 0) && hasAmount(quote.base) ? (
                  <Row
                    label={
                      quoteOnly
                        ? `${draft.details.hours} h × ${draft.details.cleaners} cleaner${
                            draft.details.cleaners === 1 ? '' : 's'
                          }`
                        : 'Fixed price'
                    }
                    value={ugx(quote.base)}
                  />
                ) : null}
                {quote.materials > 0 ? <Row label="Materials" value={ugx(quote.materials)} /> : null}
                {chosenAddOns.map((item) => {
                  const price = addOnPrice(item.id);
                  return (
                    <Row
                      key={item.id}
                      label={item.name}
                      value={
                        (quoteOnly || itemBased) && hasAmount(price) ? ugx(price) : 'Included'
                      }
                    />
                  );
                })}
                {quote.frequencyDiscount > 0 ? (
                  <Row
                    label={`${frequencyLabel(draft.details.frequency)} discount`}
                    value={`−${ugx(quote.frequencyDiscount)}`}
                    tone="credit"
                  />
                ) : null}
                {quote.promoDiscount > 0 ? (
                  <Row
                    label={`Promo ${draft.promoCode?.toUpperCase() ?? ''}`.trim()}
                    value={`−${ugx(quote.promoDiscount)}`}
                    tone="credit"
                  />
                ) : null}
              </View>

              {hasAmount(quote.total) ? (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel} maxFontSizeMultiplier={1.3}>
                    Total
                  </Text>
                  <Text style={styles.totalValue} maxFontSizeMultiplier={1.2}>
                    {ugx(quote.total)}
                  </Text>
                </View>
              ) : null}

              <Text style={styles.note} maxFontSizeMultiplier={1.3}>
                {pickup
                  ? `Pickup visit: ${Math.round(quote.minutes)} min. Final price is confirmed when you book.`
                  : `Cleaning time: ${quote.minutes / 60} h. Final price is confirmed when you book.`}
              </Text>
            </>
          )}
        </>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.emptyText} maxFontSizeMultiplier={1.3}>
            Your price appears once you choose a service.
          </Text>
        </View>
      )}
    </BottomSheet>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: 'credit' }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel} maxFontSizeMultiplier={1.3} numberOfLines={2}>
        {label}
      </Text>
      <Text
        style={[styles.rowValue, tone === 'credit' && styles.credit]}
        maxFontSizeMultiplier={1.2}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space[4], paddingTop: space[3], paddingBottom: space[4], gap: space[4] },
  context: { gap: 4 },
  contextText: { ...text.caption, color: colors.textMuted },
  rows: { gap: space[2] },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  rowLabel: { ...text.body, flex: 1, color: colors.textMuted },
  rowValue: {
    ...text.body,
    fontFamily: font.bodySemi,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  credit: { color: colors.green700 },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: space[3],
  },
  totalLabel: { ...text.h3 },
  totalValue: {
    fontFamily: font.poppinsBold,
    fontSize: 22,
    lineHeight: 28,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  note: { ...text.caption, color: colors.textMuted },
  empty: { paddingVertical: space[6], alignItems: 'center' },
  emptyText: { ...text.body, color: colors.textMuted, textAlign: 'center' },
});
