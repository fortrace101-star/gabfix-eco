import { router, useLocalSearchParams } from 'expo-router';
import {
  Banknote,
  Check,
  CreditCard,
  Smartphone,
  Tag,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { slotLabel } from '@/components/booking/slot-chips';
import { SelectableCard } from '@/components/booking/selectable-card';
import { StepperHeader } from '@/components/booking/stepper-header';
import { SummaryBar } from '@/components/booking/summary-bar';
import { MomoNumberPicker } from '@/components/payment/momo-number-picker';
import { StickyComposer } from '@/components/ui/sticky-composer';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InlineBanner } from '@/components/ui/inline-banner';
import { Input } from '@/components/ui/input';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { TopBar } from '@/components/ui/top-bar';
import { addOns } from '@/config/add-ons';
import {
  isValidDeposit,
  minimumDeposit,
  savedCardLabel,
} from '@/config/payments';
import { hourlyRate, pricing } from '@/config/pricing';

import { ScopeSummary } from '@/components/booking/scope-summary';
import { snapshotScope } from '@/lib/booking-scope';
import { createBooking } from '@/lib/api/bookings';
import { ApiError } from '@/lib/api/client';
import { forgetFormDefinition } from '@/lib/api/forms';
import { validatePromo } from '@/lib/api/promos';
import { rememberUploadTargets } from '@/lib/media-upload';
import {
  price,
  servicePricing,
  type BookingPayment,
  type PaymentMethod,
  type PaymentPlan,
} from '@/lib/pricing';
import { formatMomo, toStoredMomo, validateMomo, type MomoNetwork } from '@/lib/momo';
import { totalAccountBalance } from '@/lib/wallet';
import { useService } from '@/hooks/use-service';
import { useDraftExit, useDraftGuard } from '@/lib/use-draft-exit';
import {
  getBookingDraft,
  patchDraft,
  setPromoCode,
  startDraft,
  useBookingDraft,
} from '@/store/booking';
import { useBookings } from '@/store/bookings';
import { useSavedCards, useSavedMobileMoney } from '@/store/payment-methods';
import { chip, colors, font, radius, selectable, space, text } from '@/theme';
import { ugx } from '@/utils/format';

type DepositMode = '30' | '50' | 'custom';

/** A rejected booking, with the step that can fix it when there is one. */
type Rejection = { message: string; actionLabel?: string; action?: () => void };

type MethodInfo = {
  label: string;
  icon: LucideIcon;
  tile: string;
  iconColor: string;
  subline: string;
};

const methodInfo: Record<PaymentMethod, MethodInfo> = {
  mtn_momo: {
    label: 'MTN Mobile Money',
    icon: Smartphone,
    tile: colors.mtn,
    iconColor: colors.green900,
    subline: 'Approve the prompt on your phone',
  },
  airtel_money: {
    label: 'Airtel Money',
    icon: Smartphone,
    tile: colors.surface,
    iconColor: colors.error,
    subline: 'Approve the prompt on your phone',
  },
  visa_card: {
    label: 'Visa card',
    icon: CreditCard,
    tile: colors.surface,
    iconColor: colors.green900,
    subline: 'Secure hosted card page',
  },
  cash: {
    label: 'Cash',
    icon: Banknote,
    tile: colors.green50,
    iconColor: colors.green700,
    subline: 'Pay your cleaner on the day',
  },
};

const payNowMethods = ['mtn_momo', 'airtel_money', 'visa_card'] as const;
const balanceMethods = ['mtn_momo', 'airtel_money', 'visa_card', 'cash'] as const;

const momoNetworks: MomoNetwork[] = ['mtn_momo', 'airtel_money'];
const isMomoMethod = (method: PaymentMethod): method is MomoNetwork =>
  method === 'mtn_momo' || method === 'airtel_money';

const parseISODate = (iso: string): Date => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const frequencyLabel = (frequency: string): string =>
  ({
    once: 'One time',
    weekly: 'Weekly',
    severalPerWeek: 'Several times a week',
    monthly: 'Monthly',
  })[frequency] ?? frequency;

const editRoutes = {
  details: '/book/[slug]/details',
  'add-ons': '/book/[slug]/add-ons',
  scope: '/book/[slug]/scope',
  schedule: '/book/[slug]/schedule',
  location: '/book/[slug]/location',
} as const;

type EditTarget = keyof typeof editRoutes;

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      {title ? (
        <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

function SummaryRow({
  label,
  value,
  editLabel,
  onEdit,
}: {
  label: string;
  value: string;
  editLabel: string;
  onEdit: () => void;
}) {
  return (
    <View style={styles.summaryRow}>
      <View style={styles.summaryBody}>
        <Text style={styles.rowLabel} maxFontSizeMultiplier={1.3}>
          {label}
        </Text>
        <Text style={styles.rowValue} maxFontSizeMultiplier={1.3}>
          {value}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={editLabel}
        hitSlop={8}
        onPress={onEdit}
        style={styles.editButton}>
        <Text style={styles.editText} maxFontSizeMultiplier={1.3}>
          Edit
        </Text>
      </Pressable>
    </View>
  );
}

function PriceRow({
  label,
  amount,
  discount = false,
  strong = false,
}: {
  label: string;
  amount: number;
  discount?: boolean;
  strong?: boolean;
}) {
  return (
    <View style={[styles.priceRow, strong && styles.priceRowStrong]}>
      <Text
        style={[styles.rowLabel, strong && styles.priceTotalLabel]}
        maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
      <Text
        style={[
          styles.priceAmount,
          discount && styles.priceDiscount,
          strong && styles.priceTotal,
        ]}
        maxFontSizeMultiplier={1.2}>
        {discount ? '−' : ''}
        {ugx(amount)}
      </Text>
    </View>
  );
}

function MethodTile({
  method,
  selected,
  subline,
  onPress,
}: {
  method: PaymentMethod;
  selected: boolean;
  subline?: string;
  onPress: () => void;
}) {
  const info = methodInfo[method];
  const Icon = info.icon;
  const caption = subline ?? info.subline;

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${info.label}. ${caption}`}
      accessibilityState={{ selected }}
      // RN Web does not map accessibilityState to the DOM, so radios also need aria-checked.
      aria-checked={selected}
      onPress={onPress}
      style={[selectable.card, styles.method, selected && selectable.selected]}>
      <View style={[styles.methodLogo, { backgroundColor: info.tile }]}>
        <Icon size={24} color={info.iconColor} strokeWidth={2} />
      </View>
      <View style={styles.methodBody}>
        <Text style={styles.methodName} maxFontSizeMultiplier={1.3}>
          {info.label}
        </Text>
        <Text style={styles.methodCaption} maxFontSizeMultiplier={1.3}>
          {caption}
        </Text>
      </View>
      {selected ? (
        <View style={styles.methodCheck}>
          <Check size={14} color={colors.surface} strokeWidth={3} />
        </View>
      ) : null}
    </Pressable>
  );
}

/** P12 Review and pay. Reads the whole draft and writes `payment` before P13. */
export default function ReviewScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const draft = useBookingDraft();
  const bookings = useBookings();
  const savedCards = useSavedCards();
  const savedMobileMoney = useSavedMobileMoney();
  const accountBalance = totalAccountBalance(bookings);
  const service = useService(slug);
  // Quote services have no price to collect here: the request goes out for pricing (H10).
  // D6: hourly is quoted too. Only fixed-price services are payable at booking.
  const isQuote = service?.pricingMode !== 'fixed';
  const active = draft && draft.serviceSlug === slug ? draft : null;

  const savedPayment = getBookingDraft()?.payment;
  const [plan, setPlan] = useState<PaymentPlan>(() => savedPayment?.plan ?? 'deposit');
  const [depositMode, setDepositMode] = useState<DepositMode>(() => {
    const saved = getBookingDraft();
    const amount = saved?.payment?.depositAmount;
    if (!saved || !amount || saved.payment?.plan !== 'deposit') return '30';
    const total = price(saved).total;
    if (amount === minimumDeposit(total)) return '30';
    if (amount === Math.ceil(total * 0.5)) return '50';
    return 'custom';
  });
  const [customDeposit, setCustomDeposit] = useState(() => {
    const saved = getBookingDraft();
    const amount = saved?.payment?.depositAmount;
    if (!saved || !amount || saved.payment?.plan !== 'deposit') return '';
    const total = price(saved).total;
    if (amount === minimumDeposit(total) || amount === Math.ceil(total * 0.5)) return '';
    return String(amount);
  });
  const [payNowMethod, setPayNowMethod] = useState<PaymentMethod>(() => {
    const method = getBookingDraft()?.payment?.method;
    return method && method !== 'cash' ? method : 'mtn_momo';
  });
  const [balanceMethod, setBalanceMethod] = useState<PaymentMethod>(() => {
    const payment = getBookingDraft()?.payment;
    return payment?.balanceMethod ?? payment?.method ?? 'mtn_momo';
  });
  const [payerPhones, setPayerPhones] = useState<Partial<Record<MomoNetwork, string>>>(
    () => ({ ...(getBookingDraft()?.payment?.payerPhones ?? {}) }),
  );
  const [savedMomoIds, setSavedMomoIds] = useState<Partial<Record<MomoNetwork, string | 'new'>>>(
    () => ({ ...(getBookingDraft()?.payment?.savedMomoIds ?? {}) }),
  );
  const [saveNumber, setSaveNumber] = useState<Partial<Record<MomoNetwork, boolean>>>(
    () => ({ ...(getBookingDraft()?.payment?.saveNumber ?? {}) }),
  );
  const [momoTouched, setMomoTouched] = useState<Partial<Record<MomoNetwork, boolean>>>({});
  const [saveCard, setSaveCard] = useState(Boolean(savedPayment?.saveCard));
  const [cardChoice, setCardChoice] = useState(
    () => getBookingDraft()?.payment?.savedCardId ?? savedCards[0]?.id ?? 'new',
  );
  const [submitting, setSubmitting] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promoError, setPromoError] = useState<string>();
  const [promoChecking, setPromoChecking] = useState(false);
  const [livePromo, setLivePromo] = useState<{
    code: string;
    valid: boolean;
    discount: number;
  } | null>(null);
  const [depositTouched, setDepositTouched] = useState(false);
  const [bookingError, setBookingError] = useState<Rejection | null>(null);
  const promoCodeKey = active?.promoCode?.trim().toUpperCase() ?? '';
  const promoSubtotal = active
    ? (() => {
        const local = price(active);
        return local.base + local.materials + local.addOns - local.frequencyDiscount;
      })()
    : 0;

  useEffect(() => {
    if (!slug) return;
    const current = getBookingDraft();
    if (!current || current.serviceSlug !== slug) startDraft(slug, servicePricing(service));
  }, [slug, service]);

  // The desk owns promo values, so the review discount comes from the API rather
  // than the bundled rate card. A failed lookup keeps the local preview.
  useEffect(() => {
    if (!promoCodeKey || isQuote) {
      setLivePromo(null);
      return;
    }
    let cancelled = false;
    void validatePromo(promoCodeKey, promoSubtotal, slug)
      .then((result) => {
        if (cancelled) return;
        setLivePromo({
          code: promoCodeKey,
          valid: Boolean(result.valid),
          discount: result.valid ? Number(result.discount ?? 0) : 0,
        });
      })
      .catch(() => {
        if (!cancelled) setLivePromo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [promoCodeKey, promoSubtotal, slug, isQuote]);

  const { requestExit, requestBack, sheet } = useDraftExit({ step: 'review' });
  const draftReady = useDraftGuard(slug);

  if (!draftReady || !active) return <View style={styles.screen} />;

  // A card removed in P27b must stop being selectable here without an effect.
  const effectiveCardChoice =
    cardChoice === 'new' || savedCards.some((card) => card.id === cardChoice)
      ? cardChoice
      : (savedCards[0]?.id ?? 'new');
  const selectedCard = savedCards.find((card) => card.id === effectiveCardChoice);

  const localQuote = price(active);
  // A fixed-price job is charged at its catalogue price, with no VAT line.
  const fixedPrice = active.pricing?.mode === 'fixed';
  const subtotal = localQuote.base + localQuote.materials + localQuote.addOns - localQuote.frequencyDiscount;
  const promoDiscount = promoCodeKey
    ? livePromo?.code === promoCodeKey
      ? livePromo.discount
      : localQuote.promoDiscount
    : 0;
  const vat = fixedPrice ? 0 : Math.round((subtotal - promoDiscount) * pricing.vatRate);
  const quote = {
    ...localQuote,
    promoDiscount,
    vat,
    total: subtotal - promoDiscount + vat,
  };
  const total = quote.total;
  const minDeposit = minimumDeposit(total);
  const presetDeposit =
    depositMode === '30'
      ? minDeposit
      : depositMode === '50'
        ? Math.ceil(total * 0.5)
        : Math.round(Number(customDeposit) || 0);
  const depositValid = isValidDeposit(total, presetDeposit);
  const dueToday =
    plan === 'full_now' ? total : plan === 'deposit' && depositValid ? presetDeposit : 0;
  const balanceAfter = Math.max(total - dueToday, 0);
  const appliedPromo = promoCodeKey || undefined;

  const savedMomoByNetwork = (network: MomoNetwork) =>
    savedMobileMoney.filter((item) =>
      network === 'mtn_momo' ? item.provider === 'MTN' : item.provider === 'Airtel',
    );

  const momoSelection = (network: MomoNetwork): string | 'new' => {
    const saved = savedMomoByNetwork(network);
    const selected = savedMomoIds[network];
    if (selected && selected !== 'new' && saved.some((item) => item.id === selected)) return selected;
    return 'new';
  };

  const momoReady = (network: MomoNetwork): boolean => {
    const selection = momoSelection(network);
    if (selection !== 'new') return savedMomoByNetwork(network).some((item) => item.id === selection);
    return validateMomo(network, payerPhones[network] ?? '') === null;
  };

  const momoError = (network: MomoNetwork): string | undefined => {
    if (momoSelection(network) !== 'new' || !momoTouched[network]) return undefined;
    return validateMomo(network, payerPhones[network] ?? '') ?? undefined;
  };

  const payNowNeedsMomo = plan !== 'after_service' && isMomoMethod(payNowMethod);
  const afterNeedsMomo = plan !== 'full_now' && isMomoMethod(balanceMethod);
  const requiredMomoNetworks = momoNetworks.filter(
    (network) =>
      (payNowNeedsMomo && payNowMethod === network) || (afterNeedsMomo && balanceMethod === network),
  );
  const depositError =
    depositTouched && plan === 'deposit' && !depositValid
      ? `Enter an amount from ${ugx(minDeposit)} up to ${ugx(total - 1_000)}.`
      : undefined;

  const hasSchedule = Boolean(active.schedule);
  const hasLocation = Boolean(active.location);
  const ready =
    hasSchedule &&
    hasLocation &&
    accountBalance <= 0 &&
    (isQuote ||
      ((plan !== 'deposit' || depositValid) &&
        requiredMomoNetworks.every((network) => momoReady(network)))) ;

  const scheduleText = active.schedule
    ? `${parseISODate(active.schedule.dateISO).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      })} · ${slotLabel(active.schedule.startTime)}`
    : 'Not chosen';
  const locationText = active.location
    ? [active.location.area, active.location.street].filter(Boolean).join(' · ')
    : 'Not set';
  const addOnNames = active.addOns
    .map((id) => addOns.find((addOn) => addOn.id === id)?.name)
    .filter(Boolean)
    .join(', ');
  const detailsText = `${active.details.cleaners} cleaner${
    active.details.cleaners === 1 ? '' : 's'
  } · ${active.details.hours} h · ${frequencyLabel(active.details.frequency)}`;
  const methodLabel = methodInfo[balanceMethod].label;
  const infoText =
    plan === 'full_now'
      ? `You'll pay ${ugx(total)} now. Nothing is due after the service.`
      : plan === 'deposit'
        ? balanceMethod === 'cash'
          ? `You'll pay ${ugx(dueToday)} now and ${ugx(balanceAfter)} in cash after the service.`
          : `You'll pay ${ugx(dueToday)} now and ${ugx(balanceAfter)} after the service with ${methodLabel}.`
        : balanceMethod === 'cash'
          ? `You'll pay ${ugx(total)} in cash to your cleaner.`
          : `Nothing is due today. You'll pay ${ugx(total)} after the service with ${methodLabel}.`;

  const edit = (target: EditTarget) => {
    router.push({ pathname: editRoutes[target], params: { slug } });
  };

  /**
   * `POST /bookings` rejects with a code the customer can act on: a slot taken while
   * they were paying, questions that changed, a missing address. Send them to the
   * step that fixes it and keep the desk's reason on screen (P12, step 4).
   */
  const rejectionFor = (cause: unknown): Rejection => {
    const message =
      cause instanceof Error
        ? cause.message
        : 'Check your connection and try again. Your choices are saved.';

    if (!(cause instanceof ApiError)) return { message };

    switch (cause.code) {
      case 'slot_unavailable':
      case 'time_required':
      case 'time_in_past':
        return {
          message,
          actionLabel: 'Choose another time',
          action: () => {
            // Drop the rejected slot so the schedule step cannot resubmit it.
            patchDraft({ schedule: undefined });
            edit('schedule');
          },
        };
      case 'address_required':
        return { message, actionLabel: 'Check the address', action: () => edit('location') };
      case 'form_version_stale':
        return {
          message,
          actionLabel: 'Review job scope',
          action: () => {
            // The cached definition is what the API just called stale; refetch it.
            void forgetFormDefinition(slug).then(() => edit('scope'));
          },
        };
      case 'invalid_form_answers':
      case 'invalid_media':
        return { message, actionLabel: 'Review job scope', action: () => edit('scope') };
      case 'service_unavailable':
        return {
          message: 'This service is no longer bookable. Pick another service to continue.',
          actionLabel: 'See services',
          action: () => router.replace('/' as never),
        };
      case 'customer_only':
        return { message };
      default:
        return { message };
    }
  };

  const onPlanChange = (next: PaymentPlan) => {
    setPlan(next);
    if (next === 'after_service') setBalanceMethod(payNowMethod);
  };

  const onPayNowMethodChange = (method: PaymentMethod) => {
    setPayNowMethod(method);
    if (balanceMethod === payNowMethod) setBalanceMethod(method);
  };

  const onApplyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setPromoError('Enter a promo code.');
      return;
    }
    setPromoChecking(true);
    try {
      const result = await validatePromo(code, promoSubtotal, slug);
      if (!result.valid) {
        setPromoError(
          result.reason === 'promo_wrong_service'
            ? 'That code is for a different service.'
            : 'That code is not valid for this booking. Check the spelling and try again.',
        );
        return;
      }
      setPromoError(undefined);
      setPromoCode(code);
      setPromoInput('');
    } catch {
      setPromoError('Could not check that code. Try again.');
    } finally {
      setPromoChecking(false);
    }
  };

  const onRemovePromo = () => {
    setPromoError(undefined);
    setPromoInput('');
    setPromoCode(undefined);
  };

  const onConfirm = async () => {
    if (submitting || !ready) return;
    setSubmitting(true);
    setBookingError(null);
    const paymentPayerPhones: Partial<Record<MomoNetwork, string>> = {};
    const paymentSavedMomoIds: Partial<Record<MomoNetwork, string | 'new'>> = {};
    const paymentSaveNumber: Partial<Record<MomoNetwork, boolean>> = {};
    requiredMomoNetworks.forEach((network) => {
      const selection = momoSelection(network);
      paymentSavedMomoIds[network] = selection;
      if (selection === 'new') {
        paymentPayerPhones[network] = payerPhones[network] ?? '';
        paymentSaveNumber[network] = Boolean(saveNumber[network]);
      } else {
        const saved = savedMomoByNetwork(network).find((item) => item.id === selection);
        if (saved) paymentPayerPhones[network] = `0${saved.phone}`;
      }
    });

    const payment: BookingPayment = {
      plan,
      method: plan === 'after_service' ? undefined : payNowMethod,
      balanceMethod: plan === 'full_now' ? payNowMethod : balanceMethod,
      payerPhones: Object.keys(paymentPayerPhones).length > 0 ? paymentPayerPhones : undefined,
      savedMomoIds: Object.keys(paymentSavedMomoIds).length > 0 ? paymentSavedMomoIds : undefined,
      saveNumber: Object.keys(paymentSaveNumber).length > 0 ? paymentSaveNumber : undefined,
      depositAmount: plan === 'deposit' ? presetDeposit : undefined,
      savedCardId:
        payNowMethod === 'visa_card' && plan !== 'after_service' ? selectedCard?.id : undefined,
      saveCard:
        plan !== 'after_service' && payNowMethod === 'visa_card' && !selectedCard
          ? saveCard
          : undefined,
    };
    if (!isQuote) patchDraft({ payment });

    try {
      const current = getBookingDraft();
      if (!current) return;
      // Write the human-readable job-details snapshot once, before the booking is saved.
      const scoped = current.scope
        ? { ...current, scope: snapshotScope(current.scope) }
        : current;
      if (scoped.scope) patchDraft({ scope: scoped.scope });
      const bookingResult = await createBooking(
        scoped,
        isQuote ? 0 : total,
      );
      const { bookingId, uploads, priceBreakdown } = bookingResult;
      // Keep the signed upload targets so P14 can start the byte queue.
      rememberUploadTargets(bookingId, uploads);

      // The server owns the final price and promo decision; mirror its breakdown back
      // so the payment screen uses the desk's numbers instead of the local preview.
      const serverTotal = Number(priceBreakdown?.total ?? 0);
      const serverPromo = Number(priceBreakdown?.promoDiscount ?? 0);

      // The booking response is authoritative: a code that was invalid locally can
      // still have been priced by the desk, and the payment must use that discount.
      const settledPromo = isQuote ? 0 : serverPromo;
      const settledTotal = isQuote ? 0 : serverTotal;
      const settledDeposit =
        depositMode === '30'
          ? minimumDeposit(settledTotal)
          : depositMode === '50'
            ? Math.ceil(settledTotal * 0.5)
            : Math.max(0, Math.min(Math.round(Number(customDeposit) || 0), settledTotal - 1_000));
      const settledDue =
        plan === 'full_now'
          ? settledTotal
          : plan === 'deposit' && isValidDeposit(settledTotal, settledDeposit)
            ? settledDeposit
            : 0;

      if (settledDue > 0) {
        const payNowNetwork = isMomoMethod(payNowMethod) ? payNowMethod : undefined;
        const payNowSelection = payNowNetwork ? momoSelection(payNowNetwork) : 'new';
        const payNowPhone = payNowNetwork
          ? payNowSelection !== 'new'
            ? (savedMomoByNetwork(payNowNetwork).find((item) => item.id === payNowSelection)?.phone ??
              '')
            : toStoredMomo(payerPhones[payNowNetwork] ?? '')
          : '';

        router.push({
          pathname: '/payment/[id]',
          params: {
            id: bookingId,
            bookingId,
            slug,
            amount: String(settledDue),
            method: payNowMethod,
            phone: payNowPhone,
            network: payNowNetwork ?? '',
            saveNumber:
              payNowNetwork && payNowSelection === 'new' && saveNumber[payNowNetwork] ? '1' : '0',
            last4: selectedCard?.last4 ?? 'new',
            saveCard:
              payNowMethod === 'visa_card' && plan !== 'after_service' && !selectedCard && saveCard
                ? '1'
                : '0',
            total: String(settledTotal),
            promoDiscount: String(settledPromo),
          },
        });
      } else {
        router.push({
          pathname: '/book/[slug]/confirmed',
          params: {
            slug,
            bookingId,
            paid: '0',
            total: String(settledTotal),
            promoDiscount: String(settledPromo),
          },
        });
      }
    } catch (cause) {
      setBookingError(rejectionFor(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <StickyComposer style={styles.screen}>
      <TopBar
        title={service?.name ?? 'Review'}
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
      <StepperHeader current={5} />
      {sheet}

      <KeyboardScreen
        contentContainerStyle={styles.content}
        footer={
          <SummaryBar
            caption={isQuote ? 'Nothing due today' : 'Pay now'}
            total={isQuote ? 0 : dueToday}
            valueLabel={
              isQuote
                ? service?.pricingMode === 'hourly'
                  ? `${ugx(hourlyRate(pricing.minimumHours))}/hr`
                  : 'Custom quote'
                : undefined
            }
            actionLabel={
              submitting
                ? isQuote
                  ? 'Sending…'
                  : 'Starting…'
                : isQuote
                  ? 'Request quote'
                  : dueToday > 0
                    ? `Pay ${ugx(dueToday)} and confirm`
                    : 'Confirm booking'
            }
            onPress={onConfirm}
            disabled={!ready || submitting}
          />
        }>
        <View style={styles.intro}>
          <Text style={styles.title} maxFontSizeMultiplier={1.3}>            {isQuote
              ? service?.pricingMode === 'hourly'
                ? 'Request an hourly quote'
                : 'Review your request'
              : 'Review and pay'}
          </Text>
          <Text style={styles.subtitle} maxFontSizeMultiplier={1.3}>
            {isQuote
              ? 'Check the details, then send your request for a quote.'
              : 'Check the booking, then choose when to pay.'}
          </Text>
        </View>

        {bookingError ? (
          <InlineBanner
            variant="error"
            title="Could not start the booking"
            message={bookingError.message}
            actionLabel={bookingError.actionLabel}
            onAction={bookingError.action}
            onDismiss={() => setBookingError(null)}
          />
        ) : null}

        {!hasSchedule || !hasLocation ? (
          <View style={styles.warning}>
            <Text style={styles.warningText} maxFontSizeMultiplier={1.3}>
              Add a time and an address before confirming this booking.
            </Text>
          </View>
        ) : null}
        {accountBalance > 0 ? (
          <View style={styles.accountBlock}>
            <Text style={styles.accountBlockTitle} maxFontSizeMultiplier={1.3}>
              Clear your account balance to book
            </Text>
            <Text style={styles.accountBlockBody} maxFontSizeMultiplier={1.3}>
              You owe {ugx(accountBalance)} in cash late fees. Pay it in Payments and wallet before
              placing a new booking.
            </Text>
            <Button
              label="Open Payments and wallet"
              variant="secondary"
              onPress={() => router.push('/profile/payments' as never)}
              style={styles.accountBlockButton}
            />
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle} maxFontSizeMultiplier={1.3}>
              {service?.name ?? 'Your booking'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit job details"
              hitSlop={8}
              onPress={() => edit('details')}
              style={styles.editButton}>
              <Text style={styles.editText} maxFontSizeMultiplier={1.3}>
                Edit
              </Text>
            </Pressable>
          </View>
          <SummaryRow
            label="When"
            value={scheduleText}
            editLabel="Edit date and time"
            onEdit={() => edit('schedule')}
          />
          <SummaryRow
            label="Where"
            value={locationText}
            editLabel="Edit address"
            onEdit={() => edit('location')}
          />
          <SummaryRow
            label="Cleaners and length"
            value={detailsText}
            editLabel="Edit cleaners and length"
            onEdit={() => edit('details')}
          />
          {isQuote ? null : (
            <SummaryRow
              label="Extras"
              value={addOnNames || 'None'}
              editLabel="Edit extras"
              onEdit={() => edit('add-ons')}
            />
          )}
          <View style={styles.scopeBlock}>
            <View style={styles.summaryRow}>
              <View style={styles.summaryBody}>
                <Text style={styles.rowLabel} maxFontSizeMultiplier={1.3}>
                  Job scope
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit job scope"
                hitSlop={8}
                onPress={() => edit('scope')}
                style={styles.editButton}>
                <Text style={styles.editText} maxFontSizeMultiplier={1.3}>
                  Edit
                </Text>
              </Pressable>
            </View>
            <ScopeSummary
              scope={active.scope}
              media={active.media?.items ?? []}
              compact
              hideLabels
            />
          </View>
        </View>

        {isQuote ? (
          <View style={styles.quoteNote}>
            <Text style={styles.quoteNoteTitle} maxFontSizeMultiplier={1.3}>
              {service?.pricingMode === 'hourly' ? 'Hourly quote' : 'Custom quote'}
            </Text>
            <Text style={styles.quoteNoteBody} maxFontSizeMultiplier={1.3}>
              {service?.pricingMode === 'hourly'
                ? 'Send your request and we&apos;ll confirm the hours and crew, then reply with a fixed quote to approve before any work starts — nothing is charged today.'
                : 'We price this job from the details you gave us. Send your request and we&apos;ll reply with a quote to approve before any work starts — nothing is charged today.'}
            </Text>
            {active.promoCode ? (
              <Text style={styles.quoteNoteBody} maxFontSizeMultiplier={1.3}>
                Promo {active.promoCode} is saved and will be applied when your quote is ready.
              </Text>
            ) : null}
          </View>
        ) : null}

        {!isQuote ? (
          <>
        <Section title="Promo code">
          {appliedPromo ? (
            <View style={styles.promoApplied}>
              <Tag size={16} color={colors.green700} strokeWidth={2} />
              <Text style={styles.promoAppliedText} maxFontSizeMultiplier={1.3}>
                {appliedPromo} · −{ugx(quote.promoDiscount)}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove promo code"
                hitSlop={12}
                onPress={onRemovePromo}
                style={styles.promoRemove}>
                <X size={16} color={colors.green700} strokeWidth={2.5} />
              </Pressable>
            </View>
          ) : (
            <View style={styles.promoRow}>
              <Input
                containerStyle={styles.promoInput}
                accessibilityLabel="Promo code"
                placeholder="Enter a code"
                value={promoInput}
                onChangeText={(value) => {
                  setPromoInput(value);
                  if (promoError) setPromoError(undefined);
                }}
                autoCapitalize="characters"
                autoCorrect={false}
                error={promoError}
                returnKeyType="done"
                onSubmitEditing={onApplyPromo}
              />
              <Button
                label="Apply"
                variant="secondary"
                small
                loading={promoChecking}
                disabled={promoChecking}
                onPress={onApplyPromo}
                style={styles.apply}
              />
            </View>
          )}
        </Section>

        <View style={styles.card}>
          <Text style={styles.cardTitle} maxFontSizeMultiplier={1.3}>
            Price details
          </Text>
          <PriceRow
            label={
              fixedPrice
                ? `${service?.name ?? 'Service'} · fixed price`
                : `Cleaning · ${active.details.cleaners} × ${active.details.hours} h × ${ugx(
                    hourlyRate(active.details.hours),
                  )}`
            }
            amount={quote.base}
          />
          {quote.materials > 0 ? <PriceRow label="Materials" amount={quote.materials} /> : null}
          {quote.addOns > 0 ? <PriceRow label="Add-ons" amount={quote.addOns} /> : null}
          {quote.frequencyDiscount > 0 ? (
            <PriceRow label="Frequency discount" amount={quote.frequencyDiscount} discount />
          ) : null}
          {quote.promoDiscount > 0 ? (
            <PriceRow
              label={`Promo ${appliedPromo ?? ''}`.trim()}
              amount={quote.promoDiscount}
              discount
            />
          ) : null}
          {quote.vat > 0 ? <PriceRow label="VAT (18%)" amount={quote.vat} /> : null}
          <View style={styles.divider} />
          <PriceRow label="Total" amount={total} strong />
        </View>

        <Section title="When would you like to pay?">
          <View style={styles.cards}>
            <SelectableCard
              title="Pay in full now"
              subtitle={`${ugx(total)} today`}
              selected={plan === 'full_now'}
              onPress={() => onPlanChange('full_now')}
            />
            <SelectableCard
              title="Pay a deposit now"
              subtitle="Pay part now, the rest after the service"
              selected={plan === 'deposit'}
              onPress={() => onPlanChange('deposit')}
            />
            <SelectableCard
              title="Pay after service"
              subtitle="Nothing today"
              selected={plan === 'after_service'}
              onPress={() => onPlanChange('after_service')}
            />
          </View>
        </Section>

        {plan === 'deposit' ? (
          <View style={styles.deposit}>
            <View style={styles.depositChips}>
              {(
                [
                  { value: '30', label: '30%' },
                  { value: '50', label: '50%' },
                  { value: 'custom', label: 'Custom' },
                ] as const
              ).map((option) => {
                const selected = depositMode === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityLabel={`Deposit ${option.label}`}
                    accessibilityState={{ selected }}
                    aria-checked={selected}
                    onPress={() => {
                      setDepositMode(option.value);
                      setDepositTouched(true);
                    }}
                    style={[chip.base, chip.pill, styles.depositChip, selected && chip.selected]}>
                    <Text
                      style={[styles.depositChipText, selected && styles.depositChipTextOn]}
                      maxFontSizeMultiplier={1.3}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {depositMode === 'custom' ? (
              <Input
                label="Deposit amount"
                prefix="UGX"
                value={customDeposit}
                onChangeText={(value) => setCustomDeposit(value.replace(/\D/g, '').slice(0, 7))}
                onBlur={() => setDepositTouched(true)}
                keyboardType="number-pad"
                error={depositError}
                helper={`Between ${ugx(minDeposit)} and ${ugx(total - 1_000)}`}
                returnKeyType="done"
              />
            ) : null}

            <View style={styles.splitBar}>
              <View
                style={[
                  styles.splitFill,
                  { width: `${Math.min(100, Math.max(0, (presetDeposit / total) * 100))}%` },
                ]}
              />
            </View>
            <View style={styles.splitRow}>
              <Text style={styles.rowLabel} maxFontSizeMultiplier={1.3}>
                Pay now
              </Text>
              <Text style={styles.splitAmount} maxFontSizeMultiplier={1.2}>
                {ugx(presetDeposit)}
              </Text>
            </View>
            <View style={styles.splitRow}>
              <Text style={styles.rowLabel} maxFontSizeMultiplier={1.3}>
                Pay after service
              </Text>
              <Text style={styles.splitAmount} maxFontSizeMultiplier={1.2}>
                {ugx(Math.max(total - presetDeposit, 0))}
              </Text>
            </View>

            {!depositValid ? (
              <Text style={styles.errorText} maxFontSizeMultiplier={1.3}>
                Minimum deposit is {ugx(minDeposit)}. Choose 30% or enter a larger amount.
              </Text>
            ) : null}
          </View>
        ) : null}

        {plan !== 'after_service' ? (
          <Section title="Pay now with">
            {payNowMethods.map((method) => (
              <MethodTile
                key={method}
                method={method}
                selected={payNowMethod === method}
                onPress={() => onPayNowMethodChange(method)}
              />
            ))}

            {isMomoMethod(payNowMethod) ? (
              <MomoNumberPicker
                network={payNowMethod}
                saved={savedMomoByNetwork(payNowMethod)}
                selected={momoSelection(payNowMethod)}
                onSelect={(id) => setSavedMomoIds((current) => ({ ...current, [payNowMethod]: id }))}
                value={payerPhones[payNowMethod] ?? ''}
                onChange={(value) =>
                  setPayerPhones((current) => ({ ...current, [payNowMethod]: value }))
                }
                save={Boolean(saveNumber[payNowMethod])}
                onSaveChange={(save) =>
                  setSaveNumber((current) => ({ ...current, [payNowMethod]: save }))
                }
                error={momoError(payNowMethod)}
                onBlur={() => setMomoTouched((current) => ({ ...current, [payNowMethod]: true }))}
              />
            ) : null}

            {payNowMethod === 'visa_card' ? (
              <View style={styles.detailCard}>
                <Text style={styles.detailText} maxFontSizeMultiplier={1.3}>
                  Card details never touch Gabfix. Saved cards are tokenised by the payment
                  provider.
                </Text>
                <View style={styles.cardList}>
                  {savedCards.map((card) => {
                    const selected = effectiveCardChoice === card.id;
                    return (
                      <Pressable
                        key={card.id}
                        accessibilityRole="radio"
                        accessibilityLabel={`${savedCardLabel(card)}, expires ${card.expiry}`}
                        accessibilityState={{ selected }}
                        aria-checked={selected}
                        onPress={() => setCardChoice(card.id)}
                        style={[styles.cardRow, selected && styles.cardRowOn]}>
                        <CreditCard size={20} color={colors.green700} strokeWidth={2} />
                        <View style={styles.cardBody}>
                          <Text style={styles.cardName} maxFontSizeMultiplier={1.3}>
                            Visa •••• {card.last4}
                          </Text>
                          <Text style={styles.cardMeta} maxFontSizeMultiplier={1.2}>
                            Expires {card.expiry}
                          </Text>
                        </View>
                        {selected ? (
                          <Check size={18} color={colors.green700} strokeWidth={2.5} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityLabel="Use a new card"
                    accessibilityState={{ selected: effectiveCardChoice === 'new' }}
                    aria-checked={effectiveCardChoice === 'new'}
                    onPress={() => setCardChoice('new')}
                    style={[styles.cardRow, effectiveCardChoice === 'new' && styles.cardRowOn]}>
                    <Text style={styles.cardNew} maxFontSizeMultiplier={1.3}>
                      + Use a new card
                    </Text>
                    {effectiveCardChoice === 'new' ? (
                      <Check size={18} color={colors.green700} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                </View>
                {effectiveCardChoice === 'new' ? (
                  <>
                    <Text style={styles.detailText} maxFontSizeMultiplier={1.3}>
                      You&apos;ll enter the card on the secure hosted page at payment.
                    </Text>
                    <Checkbox
                      checked={saveCard}
                      onChange={setSaveCard}
                      label="Save this card for next time"
                    />
                  </>
                ) : (
                  <Text style={styles.helperText} maxFontSizeMultiplier={1.3}>
                    We&apos;ll confirm this payment with a 3-D Secure check.
                  </Text>
                )}
              </View>
            ) : null}
          </Section>
        ) : null}

        {plan === 'after_service' ? (
          <Section title="Pay after the service with">
            {balanceMethods.map((method) => (
              <MethodTile
                key={method}
                method={method}
                selected={balanceMethod === method}
                subline={
                  isMomoMethod(method)
                    ? (() => {
                        const selection = momoSelection(method);
                        if (selection !== 'new') {
                          const saved = savedMomoByNetwork(method).find((item) => item.id === selection);
                          return saved
                            ? `+256 ${formatMomo(saved.phone).replace(/^0/, '')}`
                            : methodInfo[method].subline;
                        }
                        const local = payerPhones[method] ?? '';
                        return local.length === 10
                          ? `+256 ${formatMomo(toStoredMomo(local)).replace(/^0/, '')}`
                          : methodInfo[method].subline;
                      })()
                    : undefined
                }
                onPress={() => setBalanceMethod(method)}
              />
            ))}

            {balanceMethod === 'cash' ? (
              <View style={styles.detailCard}>
                <Text style={styles.detailText} maxFontSizeMultiplier={1.3}>
                  Please have {ugx(balanceAfter)} ready for your cleaner. Your cleaner confirms
                  receipt in their app.
                </Text>
              </View>
            ) : null}

            {balanceMethod === 'visa_card' ? (
              <Text style={styles.helperText} maxFontSizeMultiplier={1.3}>
                We&apos;ll open the secure card page when the service is done.
              </Text>
            ) : null}

            {isMomoMethod(balanceMethod) ? (
              <MomoNumberPicker
                network={balanceMethod}
                saved={savedMomoByNetwork(balanceMethod)}
                selected={momoSelection(balanceMethod)}
                onSelect={(id) => setSavedMomoIds((current) => ({ ...current, [balanceMethod]: id }))}
                value={payerPhones[balanceMethod] ?? ''}
                onChange={(value) =>
                  setPayerPhones((current) => ({ ...current, [balanceMethod]: value }))
                }
                save={Boolean(saveNumber[balanceMethod])}
                onSaveChange={(save) =>
                  setSaveNumber((current) => ({ ...current, [balanceMethod]: save }))
                }
                error={momoError(balanceMethod)}
                onBlur={() => setMomoTouched((current) => ({ ...current, [balanceMethod]: true }))}
              />
            ) : null}

          </Section>
        ) : null}

        <View style={styles.info}>
          <Text style={styles.infoText} maxFontSizeMultiplier={1.3}>
            {infoText}
          </Text>
        </View>

          </>
        ) : null}

      </KeyboardScreen>
    </StickyComposer>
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
  content: { padding: space[4], paddingBottom: space[10], gap: space[5] },
  intro: { gap: space[1] },
  quoteNote: {
    backgroundColor: colors.green50,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[1],
  },
  quoteNoteTitle: { ...text.h3, color: colors.green900 },
  quoteNoteBody: { ...text.bodyM, color: colors.textMuted },
  title: { ...text.h2 },
  subtitle: { ...text.caption },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: space[4],
    gap: space[3],
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  cardTitle: { ...text.h3, flexShrink: 1 },
  section: { gap: space[3] },
  sectionTitle: { ...text.h3 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 40 },
  summaryBody: { flex: 1, gap: 2 },
  rowLabel: { ...text.caption },
  rowValue: { ...text.bodyM, fontFamily: font.bodySemi, fontSize: 14 },
  editButton: { minHeight: 32, minWidth: 48, alignItems: 'flex-end', justifyContent: 'center' },
  scopeBlock: { gap: space[2] },
  editText: { ...text.caption, color: colors.green700, fontFamily: font.bodySemi },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  promoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  promoInput: { flex: 1 },
  apply: { height: 52, paddingHorizontal: space[4] },
  promoApplied: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 48,
    paddingHorizontal: space[3],
    borderRadius: radius.input,
    backgroundColor: colors.successBg,
  },
  promoAppliedText: {
    ...text.bodyM,
    fontFamily: font.bodySemi,
    color: colors.green700,
    flex: 1,
    fontSize: 14,
  },
  promoRemove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    minHeight: 28,
  },
  priceRowStrong: { minHeight: 36 },
  priceAmount: {
    ...text.bodyM,
    fontFamily: font.bodySemi,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  priceDiscount: { color: colors.success },
  priceTotalLabel: { ...text.bodyM, fontFamily: font.bodySemi, fontSize: 15 },
  priceTotal: {
    fontFamily: font.poppinsBold,
    fontSize: 20,
    lineHeight: 26,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  cards: { gap: space[3] },
  deposit: { gap: space[3] },
  depositChips: { flexDirection: 'row', gap: space[2] },
  depositChip: { flex: 1 },
  depositChipText: { ...text.bodyM, fontFamily: font.bodySemi, fontSize: 14 },
  depositChipTextOn: { color: colors.surface },
  splitBar: {
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.green100,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  splitFill: { height: 10, borderRadius: 5, backgroundColor: colors.green500 },
  splitRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  splitAmount: {
    ...text.bodyM,
    fontFamily: font.bodySemi,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  errorText: { ...text.caption, color: colors.error },
  method: {
    alignItems: 'center',
    padding: space[3],
    gap: space[3],
    minHeight: 64,
  },
  methodLogo: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodBody: { flex: 1, gap: 2 },
  methodName: { ...text.bodyM, fontFamily: font.bodySemi, fontSize: 15 },
  methodCaption: { ...text.caption },
  methodCheck: {
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    backgroundColor: colors.green500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailCard: {
    borderRadius: radius.input,
    backgroundColor: colors.green50,
    padding: space[3],
    gap: space[2],
  },
  detailText: { ...text.caption, color: colors.green900 },
  cardList: { gap: space[2] },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 56,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.input,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardRowOn: { borderColor: colors.green500, backgroundColor: colors.surface },
  cardBody: { flex: 1, gap: 2 },
  cardName: { ...text.bodyM, fontFamily: font.bodySemi, fontSize: 14 },
  cardMeta: { ...text.caption },
  cardNew: { ...text.bodyM, fontFamily: font.bodySemi, color: colors.green700, flex: 1 },
  helperText: { ...text.caption },
  info: {
    borderRadius: radius.input,
    backgroundColor: colors.infoBg,
    padding: space[3],
  },
  infoText: { ...text.caption, color: colors.text },
  warning: {
    borderRadius: radius.input,
    backgroundColor: colors.warningBg,
    padding: space[3],
  },
  warningText: { ...text.caption, color: colors.text },
  accountBlock: {
    borderRadius: radius.input,
    backgroundColor: colors.errorBg,
    padding: space[3],
    gap: space[2],
  },
  accountBlockTitle: { ...text.bodyM, fontFamily: font.bodySemi, color: colors.error },
  accountBlockBody: { ...text.caption, color: colors.text },
  accountBlockButton: { alignSelf: 'flex-start', marginTop: space[1] },
});
