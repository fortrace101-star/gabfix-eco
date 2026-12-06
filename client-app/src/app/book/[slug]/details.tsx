import { router, useLocalSearchParams } from 'expo-router';
import { Info, Repeat, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SegmentedControl } from '@/components/booking/segmented-control';
import { SelectableCard } from '@/components/booking/selectable-card';
import { StepperHeader } from '@/components/booking/stepper-header';
import { SummaryBar } from '@/components/booking/summary-bar';
import { SummarySheet } from '@/components/booking/summary-sheet';
import { Card } from '@/components/ui/card';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { TopBar } from '@/components/ui/top-bar';
import { hourlyRate, pricing } from '@/config/pricing';
import { servicePriceLabel } from '@/config/services';
import { useService } from '@/hooks/use-service';
import { loadFormDefinition } from '@/lib/api/forms';
import { price, servicePricing } from '@/lib/pricing';
import { frequencyCards, showsExtrasPage } from '@/lib/booking-stages';
import type { BookingDetailsConfig, BookingExtrasConfig } from '@/lib/form-schema';
import { useDraftExit, useDraftGuard } from '@/lib/use-draft-exit';
import { getBookingDraft, patchDetails, startDraft, useBookingDraft } from '@/store/booking';
import { colors, font, radius, space, text } from '@/theme';
import { ugx } from '@/utils/format';

const materialsOptions = [
  { value: 'no', label: 'No' },
  { value: 'yes', label: `Yes, +${ugx(pricing.materialsPerHour)}/hr` },
] as const;

/**
 * P8 Job details. Reads and writes the persisted booking draft only, and previews the
 * server-independent price from `src/lib/pricing.ts`.
 */
export default function JobDetailsScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const draft = useBookingDraft();
  const service = useService(slug);
  const active = draft && draft.serviceSlug === slug ? draft : null;
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [detailsConfig, setDetailsConfig] = useState<BookingDetailsConfig | undefined>(undefined);
  const [extrasConfig, setExtrasConfig] = useState<BookingExtrasConfig | undefined>(undefined);
  const [hasExtras, setHasExtras] = useState(false);
  const [extrasReady, setExtrasReady] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    void loadFormDefinition(slug, { force: true }).then((definition) => {
      if (cancelled) return;
      setDetailsConfig(definition?.schema?.booking?.details);
      const extras = definition?.schema?.booking?.extras;
      setExtrasConfig(extras);
      setHasExtras(showsExtrasPage(extras));
      setExtrasReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // A new service starts a fresh draft; returning to the same service keeps the edits.
  useEffect(() => {
    if (!slug) return;
    const current = getBookingDraft();
    if (!current || current.serviceSlug !== slug) startDraft(slug, servicePricing(service));
  }, [slug, service]);

  const { requestExit, requestBack, sheet } = useDraftExit({ step: 'details' });
  const ready = useDraftGuard(slug, { entry: true });

  if (!ready || !active) return <View style={styles.screen} />;

  const { details } = active;
  const quote = price(active);
  const instructions = details.instructions ?? '';
  const recurring = details.frequency !== 'once';

  const cards = frequencyCards(detailsConfig);

  const onNext = () => {
    if (hasExtras) {
      router.push({ pathname: '/book/[slug]/add-ons', params: { slug } });
      return;
    }
    router.push({ pathname: '/book/[slug]/scope', params: { slug } });
  };

  return (
    <View style={styles.screen}>
      <TopBar
        title={service?.name ?? 'Job details'}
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

      <KeyboardScreen
        contentContainerStyle={styles.content}
        footer={
          <SummaryBar
            caption={
              service?.pricingMode === 'fixed'
                ? 'Fixed price · no hourly rate'
                : service?.pricingMode === 'hourly'
                  ? 'Hourly rate · crew planned by Gabfix'
                  : 'Priced after we review the job'
            }
            total={service?.pricingMode === 'fixed' ? quote.total : 0}
            valueLabel={
              service?.pricingMode === 'fixed'
                ? undefined
                : service?.pricingMode === 'hourly'
                  ? `${ugx(hourlyRate(pricing.minimumHours))}/hr`
                  : 'Custom quote'
            }
            actionLabel="Next"
            onPress={onNext}
            onDetailsPress={() => setSummaryOpen(true)}
          />
        }>
        <View style={styles.group}>
          <Text style={styles.label} maxFontSizeMultiplier={1.3}>
            {detailsConfig?.priceHeading ?? (service?.pricingMode === 'fixed' ? 'Fixed price' : 'How this is priced')}
          </Text>
          {service?.pricingMode === 'fixed' ? (
            <Card>
              <Text style={styles.label} maxFontSizeMultiplier={1.3}>
                {servicePriceLabel(service)}
              </Text>
              <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
                {detailsConfig?.fixedPriceNote ?? 'Payable at booking. Crew size and time are planned by Gabfix.'}
              </Text>
            </Card>
          ) : (
            <Card>
              <Text style={styles.priceTitle} maxFontSizeMultiplier={1.3}>
                {service?.pricingMode === 'hourly'
                  ? `${ugx(hourlyRate(pricing.minimumHours))} per hour`
                  : 'Custom quote'}
              </Text>
              <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
                {service?.pricingMode === 'hourly'
                  ? (detailsConfig?.hourlyNote ?? 'You see the hourly rate now. After we review the job we send a fixed quote with the hours and crew. Nothing is due at booking.')
                  : (detailsConfig?.quoteNote ?? 'Tell us about the job next. We review it and send a fixed quote. Nothing is due at booking.')}
              </Text>
            </Card>
          )}
          <View style={styles.hint}>
            <Info size={16} color={colors.textMuted} strokeWidth={2} />
            <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
              {detailsConfig?.reassurance ?? 'Gabfix plans the crew and hours for every job.'}
            </Text>
          </View>
        </View>

        {detailsConfig?.showFrequency === false ? null : (
          <View style={styles.group}>
            <Text style={styles.label} maxFontSizeMultiplier={1.3}>
              {detailsConfig?.heading ?? 'How often?'}
            </Text>
            <View style={styles.cards}>
              {cards.map((option) => (
                <SelectableCard
                  key={option.value}
                  title={option.title}
                  subtitle={option.subtitle}
                  benefit={option.benefit}
                  discount={option.discount}
                  selected={details.frequency === option.value}
                  onPress={() => patchDetails({ frequency: option.value })}
                />
              ))}
            </View>
            {recurring ? (
              <View style={styles.banner}>
                <Repeat size={18} color={colors.green700} strokeWidth={2} />
                <Text style={styles.bannerText} maxFontSizeMultiplier={1.3}>
                  {detailsConfig?.recurringBanner ?? "We'll aim to keep the same crew each time."}
                </Text>
              </View>
            ) : null}
          </View>
        )}

        {detailsConfig?.showMaterials === false ? null : (
          <View style={styles.group}>
            <Text style={styles.label} maxFontSizeMultiplier={1.3}>
              {detailsConfig?.materialsLabel ?? 'Cleaning materials?'}
            </Text>
            <SegmentedControl
              options={materialsOptions}
              value={details.materials ? 'yes' : 'no'}
              onChange={(materials) => patchDetails({ materials: materials === 'yes' })}
            />
            <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
              {detailsConfig?.materialsHint ?? 'Brings mops, cloths and cleaning products for every cleaner, every hour.'}
            </Text>
          </View>
        )}

        {detailsConfig?.showInstructions === false ? null : (
          <View style={styles.group}>
            <Text style={styles.label} maxFontSizeMultiplier={1.3}>
              {detailsConfig?.instructionsLabel ?? 'Anything the cleaner should know?'}
            </Text>
            <TextInput
              accessibilityLabel="Instructions for your cleaner"
              maxLength={300}
              multiline
              onChangeText={(value) => patchDetails({ instructions: value })}
              placeholder={detailsConfig?.instructionsPlaceholder ?? 'e.g. The gate code is 2468, please start with the kitchen.'}
              placeholderTextColor={colors.placeholder}
              style={styles.textArea}
              textAlignVertical="top"
              value={instructions}
            />
            <Text style={styles.counter} maxFontSizeMultiplier={1.3}>
              {instructions.length}/300
            </Text>
          </View>
        )}
      </KeyboardScreen>

      <SummarySheet
        draft={active}
        onClose={() => setSummaryOpen(false)}
        serviceName={service?.name}
        visible={summaryOpen}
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
  content: { padding: space[4], paddingBottom: space[8], gap: space[6] },
  group: { gap: space[3] },
  label: { ...text.h3 },
  priceTitle: { ...text.h2 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  hintText: { ...text.caption, flexShrink: 1 },
  cards: { gap: space[3] },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    backgroundColor: colors.successBg,
    borderRadius: radius.input,
    padding: space[3],
  },
  bannerText: { ...text.caption, color: colors.green700, flex: 1 },
  textArea: {
    minHeight: 120,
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
  counter: { ...text.caption, textAlign: 'right', marginTop: -space[2] },
});
