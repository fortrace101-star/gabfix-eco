import { router, useLocalSearchParams } from 'expo-router';
import { Info, Repeat, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SegmentedControl } from '@/components/booking/segmented-control';
import { SelectableCard } from '@/components/booking/selectable-card';
import { CounterStepper } from '@/components/ui/counter-stepper';
import { StepperHeader } from '@/components/booking/stepper-header';
import { SummaryBar } from '@/components/booking/summary-bar';
import { SummarySheet } from '@/components/booking/summary-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { OfflineNotice, OfflineState } from '@/components/ui/offline-state';
import { TopBar } from '@/components/ui/top-bar';
import { activeServiceItems, isLabourOnlyPrice, serviceHourlyRate, servicePriceLabel } from '@/config/services';
import { useServiceState } from '@/hooks/use-service';
import { hasApiBaseUrl } from '@/lib/config';
import { loadFormDefinitionDetailed } from '@/lib/api/forms';
import { frequencyCards, isPickupService, showsExtrasPage } from '@/lib/booking-stages';
import { registerFormSchema } from '@/config/form-schemas';
import { reconcileDraft } from '@/lib/draft-reconcile';
import { pick, STAGE1_DEFAULTS as D } from '@/lib/stage1-defaults';
import { validateDetails } from '@/lib/stage1-validation';
import { itemLines, price, servicePricing } from '@/lib/pricing';
import type { BookingDetailsConfig, BookingExtrasConfig } from '@/lib/form-schema';
import { useDraftExit, useDraftGuard } from '@/lib/use-draft-exit';
import {
  clearBookingAttempt,
  getBookingDraft,
  patchDetails,
  patchDraft,
  replaceDraft,
  startDraft,
  useBookingDraft,
} from '@/store/booking';
import { hasSeenServiceUpdate, markServiceUpdateSeen } from '@/store/service-updates';
import { colors, font, radius, space, text } from '@/theme';
import { ugx } from '@/utils/format';

const materialsOptions = [
  { value: 'no', label: 'No' },
  { value: 'yes', label: 'Yes' },
] as const;

/**
 * P8 Job details. Reads and writes the persisted booking draft only, and previews the
 * server-independent price from `src/lib/pricing.ts`.
 */
export default function JobDetailsScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const draft = useBookingDraft();
  const {
    service,
    loading: serviceLoading,
    offline: serviceOffline,
    refresh: refreshService,
  } = useServiceState(slug);
  const active = draft && draft.serviceSlug === slug ? draft : null;
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [detailsConfig, setDetailsConfig] = useState<BookingDetailsConfig | undefined>(undefined);
  const [extrasConfig, setExtrasConfig] = useState<BookingExtrasConfig | undefined>(undefined);
  const [hasExtras, setHasExtras] = useState(false);
  const [extrasReady, setExtrasReady] = useState(false);
  const [formBlocked, setFormBlocked] = useState(false);
  const [formOffline, setFormOffline] = useState(false);
  const [formAttempt, setFormAttempt] = useState(0);
  /** F15: what changed in the saved draft because the service was edited in the dashboard. */
  const [updateNotes, setUpdateNotes] = useState<string[]>([]);
  /** F16: only show the required-field error once the customer has tried to continue. */
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setFormBlocked(false);
    void loadFormDefinitionDetailed(slug, { force: true }).then((loaded) => {
      if (cancelled) return;
      const definition = loaded.definition;
      setFormOffline(loaded.offline);
      if (hasApiBaseUrl && loaded.offline && !definition) {
        setFormBlocked(true);
        setExtrasReady(true);
        return;
      }
      const schema = definition?.schema;
      setDetailsConfig(schema?.booking?.details);
      const extras = schema?.booking?.extras;
      setExtrasConfig(extras);
      setHasExtras(showsExtrasPage(extras));

      // F15: resume replays the saved draft, so reconcile it against the live service.
      const current = getBookingDraft();
      if (definition && current?.serviceSlug === slug) {
        registerFormSchema(definition.schema);
        const result = reconcileDraft(current, {
          definition,
          pricing: servicePricing(service),
          priceLabel: service ? servicePriceLabel(service) : undefined,
          items: service
            ? activeServiceItems(service).map((item) => ({ id: item.id, maxQuantity: item.maxQuantity }))
            : undefined,
        });
        if (result.changed) {
          // The notice is per customer and per service edit, like a used promo code:
          // it shows once, then stays quiet until the service is edited again.
          const seenKey = `${definition.id}@${definition.version}|${JSON.stringify(servicePricing(service) ?? {})}`;
          const alreadySeen = hasSeenServiceUpdate(slug, seenKey);
          markServiceUpdateSeen(slug, seenKey);
          replaceDraft({ ...result.draft, seenUpdateVersion: seenKey });
          // The held booking no longer matches the draft it was created from.
          clearBookingAttempt();
          if (!alreadySeen) setUpdateNotes(result.notes);
        }
      }

      setExtrasReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, service, formAttempt]);

  // Pickup services skip details and go straight to the basket screen.
  useEffect(() => {
    if (service && isPickupService(service)) {
      router.replace({ pathname: '/book/[slug]/items', params: { slug } });
    }
  }, [service, slug]);

  // A new service starts a fresh draft; returning to the same service keeps the edits.
  // Wait for the live service in API mode so the draft keeps its item catalogue.
  useEffect(() => {
    if (!slug) return;
    const current = getBookingDraft();
    if (!current || current.serviceSlug !== slug) {
      if (hasApiBaseUrl && service === undefined) return;
      startDraft(slug, servicePricing(service));
      return;
    }
    if (service) {
      const livePricing = servicePricing(service);
      if (JSON.stringify(livePricing) !== JSON.stringify(current.pricing)) {
        patchDraft({ pricing: livePricing });
      }
    }
  }, [slug, service]);

  const { requestExit, requestBack, sheet } = useDraftExit({ step: 'details' });
  const ready = useDraftGuard(slug, { entry: true });

  if (hasApiBaseUrl && service === undefined) {
    if (serviceLoading) {
      return (
        <View style={[styles.screen, styles.center]}>
          <ActivityIndicator color={colors.green500} />
          <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
            Loading service and prices…
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.screen}>
        <OfflineState
          title="Service and prices are not available"
          body="Connect to load the latest prices. Nothing is shown from an old fallback price list."
          onRetry={refreshService}
        />
      </View>
    );
  }
  if (formBlocked) {
    return (
      <View style={styles.screen}>
        <OfflineState
          title="Booking details are not available"
          body="Connect to load the latest booking questions and prices. Saved details show when available."
          onRetry={() => {
            setExtrasReady(false);
            setFormAttempt((value) => value + 1);
          }}
        />
      </View>
    );
  }
  if (hasApiBaseUrl && !extrasReady) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator color={colors.green500} />
        <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
          Loading booking details…
        </Text>
      </View>
    );
  }
  if (!ready || !active) return <View style={styles.screen} />;

  const { details } = active;
  const quote = price(active);
  const instructions = details.instructions ?? '';
  const recurring = details.frequency !== 'once';
  // Size-based fixed pricing: the customer picks items on the next step.
  const itemBased = activeServiceItems(service).length > 0;
  const hourly = serviceHourlyRate(service);
  const pickedItems = itemBased ? itemLines(active) : [];
  const pickedCount = pickedItems.reduce((sum, line) => sum + line.quantity, 0);

  const cards = frequencyCards(detailsConfig);
  const errors = validateDetails(details, detailsConfig);
  const blocked = Object.keys(errors).length > 0;

  const onNext = () => {
    // F16: a required Stage 1 answer blocks the step instead of silently continuing.
    if (blocked) {
      setTouched(true);
      return;
    }
    if (service?.pricingMode === 'hourly') {
      patchDetails({ hours: details.hours, hoursConfirmed: true });
    }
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
              itemBased
                ? pickedCount > 0
                  ? `${pickedCount} item${pickedCount === 1 ? '' : 's'} · ${Math.round(quote.minutes)} min`
                  : 'Choose your items next · price updates live'
                : service?.pricingMode === 'fixed'
                  ? isLabourOnlyPrice(service)
                    ? 'Labour only · parts/ materials extra'
                    : 'Fixed price · no hourly rate'
                  : service?.pricingMode === 'hourly'
                    ? hourly
                      ? `${ugx(hourly)}/hr · ${details.cleaners} cleaner${details.cleaners === 1 ? '' : 's'} · ${details.hours} hr${details.hours === 1 ? '' : 's'}`
                      : 'Hourly rate · crew planned by Gabfix'
                    : 'Priced after we review the job'
            }
            total={
              itemBased
                ? pickedCount > 0
                  ? quote.total
                  : 0
                : service?.pricingMode === 'fixed'
                  ? quote.total
                  : service?.pricingMode === 'hourly' && hourly
                    ? quote.total
                    : 0
            }
            valueLabel={
              itemBased
                ? pickedCount > 0
                  ? undefined
                  : service
                    ? servicePriceLabel(service)
                    : undefined
                : service?.pricingMode === 'fixed'
                  ? undefined
                  : service?.pricingMode === 'hourly'
                    ? hourly
                      ? undefined
                      : 'Hourly rate'
                    : 'Custom quote'
            }
            actionLabel="Next"
            disabled={blocked}
            onPress={onNext}
            onDetailsPress={() => setSummaryOpen(true)}
          />
        }>
        {serviceOffline || formOffline ? <OfflineNotice /> : null}
        <View style={styles.group}>
          <Text style={styles.label} maxFontSizeMultiplier={1.3}>
            {pick(
              detailsConfig?.priceHeading,
              service?.pricingMode === 'fixed' ? D.details.priceHeadingFixed : D.details.priceHeading,
            )}
          </Text>
          {service?.pricingMode === 'fixed' ? (
            <Card>
              <Text style={styles.label} maxFontSizeMultiplier={1.3}>
                {servicePriceLabel(service)}
              </Text>
              <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
                {itemBased
                  ? 'You choose the items on the next step. The total and visit length update as you pick.'
                  : isLabourOnlyPrice(service)
                    ? 'Labour price only. Parts or materials cost extra if needed.'
                    : pick(
                        detailsConfig?.fixedPriceNote,
                        D.details.fixedPriceNote,
                      )}
              </Text>
            </Card>
          ) : (
            <Card>
              <Text style={styles.priceTitle} maxFontSizeMultiplier={1.3}>
                {service?.pricingMode === 'hourly'
                  ? hourly
                    ? ugx(quote.total)
                    : 'Hourly rate'
                  : 'Custom quote'}
              </Text>
              <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
                {service?.pricingMode === 'hourly'
                  ? hourly
                    ? `${ugx(hourly)}/hr · ${details.cleaners} cleaner${details.cleaners === 1 ? '' : 's'} · ${details.hours} hr${details.hours === 1 ? '' : 's'}`
                    : pick(
                        detailsConfig?.hourlyNote,
                        D.details.hourlyNote,
                      )
                  : pick(
                      detailsConfig?.quoteNote,
                      D.details.quoteNote,
                    )}
              </Text>
            </Card>
          )}
          {updateNotes.length > 0 ? (
            <Card tone="muted" style={styles.notice}>
              <Text style={styles.label} maxFontSizeMultiplier={1.3}>
                This service was updated while you were away
              </Text>
              {updateNotes.map((note) => (
                <Text key={note} style={styles.hintText} maxFontSizeMultiplier={1.3}>
                  • {note}
                </Text>
              ))}
              <Button label="Got it" variant="ghost" small onPress={() => setUpdateNotes([])} />
            </Card>
          ) : null}
          <View style={styles.hint}>
            <Info size={16} color={colors.textMuted} strokeWidth={2} />
            <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
              {pick(detailsConfig?.reassurance, D.details.reassurance)}
            </Text>
          </View>
        </View>

        {detailsConfig?.showFrequency === false ? null : (
          <View style={styles.group}>
            <Text style={styles.label} maxFontSizeMultiplier={1.3}>
              {pick(detailsConfig?.heading, D.details.heading)}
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
            {touched && errors.frequency ? (
              <Text style={styles.error} accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3}>
                {errors.frequency}
              </Text>
            ) : null}
            {recurring ? (
              <View style={styles.banner}>
                <Repeat size={18} color={colors.green700} strokeWidth={2} />
                <Text style={styles.bannerText} maxFontSizeMultiplier={1.3}>
                  {pick(detailsConfig?.recurringBanner, D.details.recurringBanner)}
                </Text>
              </View>
            ) : null}
          </View>
        )}

        {service?.pricingMode === 'hourly' ? (
          <View style={styles.group}>
            <CounterStepper
              label="Hours"
              value={details.hours}
              min={2}
              max={8}
              onChange={(hours) => patchDetails({ hours })}
            />
            <CounterStepper
              label="Cleaners"
              value={details.cleaners}
              min={1}
              max={4}
              onChange={(cleaners) => patchDetails({ cleaners })}
            />
          </View>
        ) : null}

        {detailsConfig?.technicians?.enabled ? (
          <View style={styles.group}>
            <CounterStepper
              label="Technicians"
              value={details.technicians ?? 1}
              min={1}
              max={detailsConfig.technicians.max ?? 4}
              onChange={(technicians) => patchDetails({ technicians })}
            />
          </View>
        ) : null}

        {detailsConfig?.showMaterials === false || itemBased ? null : (
          <View style={styles.group}>
            <Text style={styles.label} maxFontSizeMultiplier={1.3}>
              {pick(detailsConfig?.materialsLabel, D.details.materialsLabel)}
            </Text>
            <SegmentedControl
              options={materialsOptions}
              value={details.materials ? 'yes' : 'no'}
              onChange={(materials) => patchDetails({ materials: materials === 'yes' })}
            />
            <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
              {pick(detailsConfig?.materialsHint, D.details.materialsHint)}
            </Text>
          </View>
        )}

        {detailsConfig?.showInstructions === false ? null : (
          <View style={styles.group}>
            <Text style={styles.label} maxFontSizeMultiplier={1.3}>
              {pick(detailsConfig?.instructionsLabel, D.details.instructionsLabel)}
            </Text>
            <TextInput
              accessibilityLabel="Instructions for your cleaner"
              maxLength={300}
              multiline
              onChangeText={(value) => patchDetails({ instructions: value })}
              placeholder={pick(detailsConfig?.instructionsPlaceholder, D.details.instructionsPlaceholder)}
              placeholderTextColor={colors.placeholder}
              style={styles.textArea}
              textAlignVertical="top"
              value={instructions}
            />
            <Text style={styles.counter} maxFontSizeMultiplier={1.3}>
              {instructions.length}/300
            </Text>
            {(touched || updateNotes.length > 0) && errors.instructions ? (
              <Text style={styles.error} accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3}>
                {errors.instructions}
              </Text>
            ) : null}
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
  center: { alignItems: 'center', justifyContent: 'center', gap: space[2] },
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
  notice: { gap: space[2], borderWidth: 2, borderColor: colors.error },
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
  error: { ...text.caption, color: colors.error },
});
