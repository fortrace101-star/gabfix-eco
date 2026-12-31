import { router, useLocalSearchParams } from 'expo-router';
import { Info, TriangleAlert, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AddOnCard } from '@/components/booking/add-on-card';
import { AddOnSheet } from '@/components/booking/add-on-sheet';
import { StepperHeader } from '@/components/booking/stepper-header';
import { SummaryBar } from '@/components/booking/summary-bar';
import { SummarySheet } from '@/components/booking/summary-sheet';
import { TopBar } from '@/components/ui/top-bar';
import { addOns, type AddOnId, type AddOnDefinition } from '@/config/add-ons';
import { pricing } from '@/config/pricing';
import { loadFormDefinitionDetailed } from '@/lib/api/forms';
import { hasApiBaseUrl } from '@/lib/config';
import { OfflineState } from '@/components/ui/offline-state';
import { isPickupService, showsExtrasPage } from '@/lib/booking-stages';
import { pick, STAGE1_DEFAULTS as D } from '@/lib/stage1-defaults';
import { addOnMinutes, registerCustomExtras } from '@/lib/pricing';
import { extraIcon } from '@/config/extra-icons';

import { useService } from '@/hooks/use-service';
import { addOnPrice, price, servicePricing } from '@/lib/pricing';
import { useDraftExit, useDraftGuard } from '@/lib/use-draft-exit';
import {
  getBookingDraft,
  patchDetails,
  startDraft,
  toggleAddOn,
  useBookingDraft,
} from '@/store/booking';
import { colors, font, radius, space, text } from '@/theme';
import { hasAmount, ugx } from '@/utils/format';

const maximumCleaners = 4;

const durationLabel = (minutes: number) => {
  const hours = minutes / 60;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} h`;
};

/**
 * P9 Add-ons. Optional extras that add 30 minutes each to the booking; the draft and the
 * live price come from the same store and pricing function as P8.
 */
export default function AddOnsScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const draft = useBookingDraft();
  const service = useService(slug);
  const active = draft && draft.serviceSlug === slug ? draft : null;
  const [openId, setOpenId] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [remoteExtras, setRemoteExtras] = useState<AddOnDefinition[] | null>(null);
  const [extrasReady, setExtrasReady] = useState(false);
  const [extrasHeading, setExtrasHeading] = useState<string>(D.extras.heading);
  const [extrasIntro, setExtrasIntro] = useState<string | null>(null);
  const [extrasFootnote, setExtrasFootnote] = useState<string | null>(null);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [extrasOffline, setExtrasOffline] = useState(false);
  const [extrasAttempt, setExtrasAttempt] = useState(0);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    void loadFormDefinitionDetailed(slug, { force: true }).then((loaded) => {
      if (cancelled) return;
      const definition = loaded.definition;
      if (hasApiBaseUrl && loaded.offline && !definition) {
        setExtrasOffline(true);
        setExtrasReady(true);
        return;
      }
      const cfg = definition?.schema?.booking?.extras;
      const items = (cfg?.items ?? []).filter((item) => item.active !== false);
      if (showsExtrasPage(cfg)) {
        registerCustomExtras(items);
        setRemoteExtras(
          items.map((item) => ({
            id: item.id as AddOnId,
            name: item.name,
            description: item.description,
            icon: extraIcon(item.icon),
            included: item.included ?? [],
            notIncluded: item.notIncluded ?? [],
            _minutes: item.minutes,
            _price: item.price,
          })) as unknown as AddOnDefinition[],
        );
      } else {
        setRemoteExtras([]);
      }
      setExtrasHeading(pick(cfg?.heading, D.extras.heading));
      setExtrasIntro(pick(cfg?.intro, D.extras.intro));
      setExtrasFootnote(pick(cfg?.footnote, D.extras.footnote) || null);
      setExtrasReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, extrasAttempt]);

  // Pickup services skip add-ons and go back to the basket. Other services with no
  // configured extras also skip this page.
  useEffect(() => {
    if (isRedirecting) return;
    const pickup = Boolean(service && isPickupService(service));
    if (!pickup && !(extrasReady && (remoteExtras?.length ?? 0) === 0)) return;
    setIsRedirecting(true);
    router.replace(
      pickup
        ? { pathname: '/book/[slug]/items', params: { slug } }
        : { pathname: '/book/[slug]/scope', params: { slug } },
    );
  }, [extrasReady, remoteExtras, slug, isRedirecting, service]);

  useEffect(() => {
    if (!slug) return;
    const current = getBookingDraft();
    if (!current || current.serviceSlug !== slug) startDraft(slug, servicePricing(service));
  }, [slug, service]);

  const { requestExit, requestBack, sheet } = useDraftExit({ step: 'add-ons' });
  // Items are picked on Job Scope, which comes after extras; do not bounce to the old items route.
  const ready = useDraftGuard(slug);

  if (extrasOffline) {
    return (
      <View style={styles.screen}>
        <OfflineState
          title="Extras are not available"
          body="Connect to load the latest extras and prices. Saved details show when available."
          onRetry={() => {
            setExtrasOffline(false);
            setExtrasReady(false);
            setExtrasAttempt((value) => value + 1);
          }}
        />
      </View>
    );
  }
  if (!ready || !active) return <View style={styles.screen} />;

  const { details } = active;
  const quote = price(active);
  const selectedCount = active.addOns.length;
  const displayed = remoteExtras ?? (hasApiBaseUrl ? [] : (addOns as unknown as AddOnDefinition[]));
  const sheetDefinition = displayed.find((item) => item.id === (openId as AddOnId)) ?? null;
  const longBooking = quote.minutes > pricing.maximumHours * 60;
  const canAddCleaner = details.cleaners < maximumCleaners;

  const onNext = () => {
    router.push(
      isPickupService(service)
        ? { pathname: '/book/[slug]/items', params: { slug } }
        : { pathname: '/book/[slug]/scope', params: { slug } },
    );
  };

  return (
    <View style={styles.screen}>
      <TopBar
        title={service?.name ?? 'Extras'}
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
            {extrasHeading}
          </Text>
          <Text style={styles.caption} maxFontSizeMultiplier={1.3}>
            {extrasIntro ?? D.extras.intro}
          </Text>
        </View>

        {displayed.map((addOn) => (
          <AddOnCard
            key={addOn.id}
            title={addOn.name}
            description={addOn.description}
            icon={addOn.icon}
            meta={`+${addOnMinutes(addOn.id)} min${
              hasAmount(addOnPrice(addOn.id)) ? ` · +${ugx(addOnPrice(addOn.id))}` : ''
            }`}
            selected={active.addOns.includes(addOn.id)}
            onToggle={() => toggleAddOn(addOn.id)}
            onOpenIncluded={() => setOpenId(addOn.id)}
          />
        ))}

        {longBooking ? (
          <View style={styles.warning}>
            <TriangleAlert size={18} color={colors.warning} strokeWidth={2} />
            <View style={styles.warningBody}>
              <Text style={styles.warningText} maxFontSizeMultiplier={1.3}>
                This booking is {durationLabel(quote.minutes)} long. Long bookings may need two
                cleaners.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add a cleaner"
                accessibilityState={{ disabled: !canAddCleaner }}
                disabled={!canAddCleaner}
                hitSlop={8}
                onPress={() => patchDetails({ cleaners: details.cleaners + 1 })}>
                <Text
                  style={[styles.warningLink, !canAddCleaner && styles.warningLinkOff]}
                  maxFontSizeMultiplier={1.3}>
                  {canAddCleaner ? 'Add a cleaner' : 'Maximum cleaners added'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {extrasFootnote ? (
          <Text style={styles.caption}>{extrasFootnote}</Text>
        ) : (
          <View style={styles.hint}>
            <Info size={16} color={colors.textMuted} strokeWidth={2} />
            <Text style={styles.hintText} maxFontSizeMultiplier={1.3}>
              You can add or remove extras later from booking details, up to 24 hours before.
            </Text>
          </View>
        )}
      </ScrollView>

      <SummaryBar
        caption={`${durationLabel(quote.minutes)} · ${selectedCount} extra${selectedCount === 1 ? '' : 's'}`}
        total={quote.total}
        actionLabel="Next"
        onPress={onNext}
        onDetailsPress={() => setSummaryOpen(true)}
      />

      <SummarySheet
        draft={active}
        onClose={() => setSummaryOpen(false)}
        serviceName={service?.name}
        visible={summaryOpen}
      />
      <AddOnSheet definition={sheetDefinition} onClose={() => setOpenId(null)} />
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
  content: { padding: space[4], paddingBottom: space[16], gap: space[3] },
  intro: { gap: space[1], marginBottom: space[1] },
  title: { ...text.h2 },
  caption: { ...text.caption },
  warning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    backgroundColor: colors.warningBg,
    borderRadius: radius.input,
    padding: space[3],
    marginTop: space[1],
  },
  warningBody: { flex: 1, gap: space[1] },
  warningText: { ...text.caption, color: colors.text },
  warningLink: { ...text.bodyM, fontFamily: font.bodySemi, color: colors.green700, fontSize: 13 },
  warningLinkOff: { color: colors.textMuted },
  hint: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], paddingTop: space[2] },
  hintText: { ...text.caption, flex: 1 },
});
