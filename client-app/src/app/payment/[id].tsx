import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { AlertTriangle, CreditCard, Heart, Lock, Phone, ShieldCheck, Smartphone, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Button } from '@/components/ui/button';
import { TopBar } from '@/components/ui/top-bar';
import { demoNewCard } from '@/config/payments';
import { support } from '@/config/support';
import { supportsNativeDriver } from '@/lib/animation';
import {
  awaitBookingPaymentIntent,
  recordBookingPayment,
  startBookingPaymentIntent,
} from '@/lib/api/bookings';
import {
  addBookingTip,
  markPaymentFailed,
  payBookingBalance,
  payBookingDeposit,
  settleLateFees,
} from '@/store/bookings';
import { addCard, addMobileMoney } from '@/store/payment-methods';
import { colors, font, radius, space, text } from '@/theme';
import { successHaptic } from '@/utils/haptics';
import { ugx } from '@/utils/format';

const DEMO_APPROVAL_MS = 6_000;
const PROMPT_TIMEOUT_MS = 120_000;

const maskedPhone = (digits: string): string => {
  if (digits.length < 5) return `+256 ${digits}`;
  return `+256 ${digits.slice(0, 2)}• ••• ${digits.slice(-3)}`;
};

/**
 * P13 Payment Authorisation. The real screen polls `GET /payments/{id}`; with no
 * aggregator configured this build simulates the provider prompt and approval so
 * P12 → P13 → P14 can be exercised end to end.
 */
export default function PaymentScreen() {
  const params = useLocalSearchParams<{
    id?: string;
    bookingId?: string;
    slug?: string;
    amount?: string;
    method?: string;
    phone?: string;
    last4?: string;
    saveCard?: string;
    saveNumber?: string;
    network?: string;
    bookingIds?: string;
    kind?: string;
    /** F11: a first checkout payment is `kind: 'balance'` for the ledger, so say where it began. */
    origin?: string;
    from?: string;
    total?: string;
    promoDiscount?: string;
  }>();
  const bookingId = typeof params.bookingId === 'string' ? params.bookingId : 'GBX-0000000000';
  const accountIdsParam = typeof params.bookingIds === 'string' ? params.bookingIds : '';
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const amount = Number(params.amount) || 0;
  const total = typeof params.total === 'string' ? params.total : '';
  const promoDiscount =
    typeof params.promoDiscount === 'string' ? params.promoDiscount : '';
  const method = typeof params.method === 'string' ? params.method : 'mtn_momo';
  const phone = typeof params.phone === 'string' ? params.phone : '';
  const last4 = typeof params.last4 === 'string' ? params.last4 : 'new';
  const isCard = method === 'visa_card';
  const isTip = params.kind === 'tip';
  const isBalance = params.kind === 'balance';
  const isDeposit = params.kind === 'deposit';
  const isAccount = params.kind === 'account';
  // A part-payment started from Payments still returns to Payments, not the booking.
  const fromPayments = params.from === 'payments';
  // F11: checkout keeps `kind: 'balance'` for the ledger, so the origin decides routing.
  const fromCheckout = params.origin === 'checkout';
  // Only a new booking is held after a failed authorisation; an existing booking's
  // deposit or balance payment changes nothing.
  const holdsBooking = fromCheckout || (!isTip && !isBalance && !isDeposit && !isAccount);
  const saveNewCard = !isTip && isCard && params.saveCard === '1';
  const saveNewMomo =
    !isTip &&
    !isCard &&
    params.saveNumber === '1' &&
    (method === 'mtn_momo' || method === 'airtel_money');

  const [status, setStatus] = useState<'pending' | 'approved' | 'failed'>('pending');
  // 'demo' is the local simulator; 'hosted' means the customer pays on the provider's page.
  const [phase, setPhase] = useState<'starting' | 'demo' | 'hosted'>('starting');
  const [hostedUrl, setHostedUrl] = useState<string | null>(null);
  const [instructions, setInstructions] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(PROMPT_TIMEOUT_MS / 1000);
  const [pulse] = useState(() => new Animated.Value(0));
  const [tick] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1400,
        easing: Easing.out(Easing.ease),
        useNativeDriver: supportsNativeDriver,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  // Gateway payments start their intent before anything is shown, so the customer pays on
  // the provider's own page when there is one. Providers that settle in-app (the fake
  // adapter locally) return no checkout URL and fall back to the simulated prompt below.
  const wantsGateway = !isTip && !isAccount && amount > 0 && (isDeposit || isBalance || holdsBooking);
  const intentKind = isBalance ? 'balance' : 'deposit';

  useEffect(() => {
    if (!wantsGateway) {
      setPhase('demo');
      return;
    }
    let cancelled = false;
    setPhase('starting');

    const run = async () => {
      const started = await startBookingPaymentIntent(bookingId, {
        amount,
        method,
        kind: intentKind,
      });
      if (cancelled) return;
      if (!started) {
        // No API or request failed. Do not simulate a real-money approval.
        setStatus('failed');
        if (holdsBooking) markPaymentFailed(bookingId);
        return;
      }
      const url = started.intent.checkoutUrl ?? null;
      const isDpo = started.intent.provider === 'dpo';

      // DPO mobile money without a redirect URL is a real pending payment, not a demo.
      if (isDpo && !url) {
        setPhase('hosted');
        setHostedUrl(null);
        setInstructions(started.instructions ?? null);
        const settled = await awaitBookingPaymentIntent(started.intent.id);
        if (cancelled) return;
        if (settled?.intent.status === 'paid') {
          setStatus('approved');
          successHaptic();
          return;
        }
        setStatus('failed');
        if (holdsBooking) markPaymentFailed(bookingId);
        return;
      }

      if (!url) {
        setPhase('demo');
        return;
      }

      setPhase('hosted');
      setHostedUrl(url);
      setInstructions(started.instructions ?? null);
      try {
        await Linking.openURL(url);
      } catch {
        // "Reopen payment page" below retries the navigation.
      }

      const settled = await awaitBookingPaymentIntent(started.intent.id);
      if (cancelled) return;
      if (settled?.intent.status === 'paid') {
        setStatus('approved');
        successHaptic();
        return;
      }
      setStatus('failed');
      if (holdsBooking) markPaymentFailed(bookingId);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [attempt, amount, bookingId, holdsBooking, intentKind, isAccount, isBalance, isDeposit, isTip, method, wantsGateway]);

  useEffect(() => {
    if (phase !== 'demo' || status !== 'pending') return;
    const countdown = setInterval(() => {
      setSecondsLeft((current) => Math.max(current - 1, 0));
    }, 1000);
    const approval = setTimeout(() => {
      setStatus('approved');
      successHaptic();
    }, isCard ? DEMO_APPROVAL_MS - 2_000 : DEMO_APPROVAL_MS);
    // The provider prompt expires after two minutes without an approval. The booking is
    // then held for 30 minutes before the auto-cancel sweep releases it.
    const expiry = setTimeout(() => {
      setStatus('failed');
      if (holdsBooking) markPaymentFailed(bookingId);
    }, PROMPT_TIMEOUT_MS);

    return () => {
      clearInterval(countdown);
      clearTimeout(approval);
      clearTimeout(expiry);
    };
  }, [bookingId, holdsBooking, isCard, phase, status]);

  useEffect(() => {
    if (status !== 'approved') return;
    let cancelled = false;
    let next: ReturnType<typeof setTimeout> | undefined;

    const settle = async () => {
      // Every in-app booking payment (checkout, deposit or balance) belongs in the
      // desk ledger, so only treat it as settled once the API recorded the row.
      // Without this the money lived only in this device's storage and never
      // reached the admin app.
      const isCheckoutPayment = holdsBooking && amount > 0;
      // A hosted provider has already settled the money server-side; recording it again
      // would open a second attempt for the same balance.
      if (phase !== 'hosted' && (isDeposit || isBalance || isCheckoutPayment)) {
        const recorded = await recordBookingPayment(bookingId, {
          amount,
          method,
          kind: isBalance ? 'balance' : 'deposit',
        });
        if (cancelled) return;
        if (!recorded) {
          setStatus('failed');
          return;
        }
      }

      Animated.spring(tick, { toValue: 1, useNativeDriver: supportsNativeDriver }).start();
      if (isTip) {
        addBookingTip(bookingId, amount, method);
      } else if (isDeposit) {
        payBookingDeposit(bookingId, amount, method);
      } else if (isBalance) {
        payBookingBalance(bookingId, method);
      } else if (isAccount) {
        settleLateFees(accountIdsParam.split(',').filter(Boolean), method);
      }
      if (saveNewCard) {
        addCard(demoNewCard.last4, demoNewCard.expiry);
      } else if (saveNewMomo) {
        addMobileMoney(method === 'mtn_momo' ? 'MTN' : 'Airtel', phone);
      }
      next = setTimeout(() => {
        if (isTip) {
          router.replace('/(tabs)/home');
          return;
        }
        if (isDeposit && !fromPayments) {
          router.replace({ pathname: '/booking/[id]', params: { id: bookingId } } as never);
          return;
        }
        if (!fromCheckout && (isBalance || isAccount || fromPayments)) {
          router.replace({
            pathname: '/profile/payments',
            params: {
              banner: 'balance-paid',
              ...(isAccount ? {} : { receiptId: bookingId }),
            },
          } as never);
          return;
        }
        router.replace({
          pathname: '/book/[slug]/confirmed',
          params: {
            slug,
            bookingId,
            paid: String(amount),
            ...(total ? { total } : {}),
            ...(promoDiscount ? { promoDiscount } : {}),
          },
        });
      }, 1600);
    };

    void settle();
    return () => {
      cancelled = true;
      if (next) clearTimeout(next);
    };
  }, [accountIdsParam, amount, bookingId, fromCheckout, fromPayments, isAccount, isBalance, isDeposit, isTip, method, phase, phone, promoDiscount, saveNewCard, saveNewMomo, slug, status, tick, total]);

  // Only genuine later payments from Profile → Payments use the balance drawer flow.
  const isBalancePayment = !fromCheckout && (isBalance || isAccount || isDeposit);

  const stop = () => {
    if (status === 'approved') return;
    Alert.alert(
      isTip ? 'Cancel this tip?' : 'Stop this payment?',
      isTip
        ? 'No tip will be charged. Your review stays saved.'
        : isBalancePayment
          ? 'Your balance stays unchanged. You can start the payment again from Payments.'
          : 'Your booking is saved. You can start the payment again from the review screen.',
      [
        { text: 'Keep waiting', style: 'cancel' },
        { text: isTip ? 'Cancel tip' : 'Stop', style: 'destructive', onPress: () => router.back() },
      ],
    );
  };

  // A failed payment returns to where it started: checkout goes back to stage 6 of the
  // same booking, a later balance payment returns to the drawer.
  const anotherMethod = () => {
    if (fromCheckout) {
      // `replace` so Back does not land on the dead payment screen.
      router.replace({
        pathname: '/book/[slug]/review',
        params: { slug, resume: bookingId, failed: '1' },
      } as never);
      return;
    }
    if (isDeposit && fromPayments) {
      router.replace({
        pathname: '/profile/payments',
        params: { reopen: '1', kind: 'balance', bookingId, amount: String(amount) },
      } as never);
      return;
    }
    if (isDeposit) {
      router.replace({ pathname: '/booking/[id]', params: { id: bookingId } } as never);
      return;
    }
    if (!isBalancePayment) {
      router.back();
      return;
    }
    router.replace({
      pathname: '/profile/payments',
      params: {
        reopen: '1',
        kind: isBalance ? 'balance' : 'account',
        amount: String(amount),
        ...(isBalance ? { bookingId } : { bookingIds: accountIdsParam }),
      },
    } as never);
  };

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, '0');

  const decline = () => {
    setStatus('failed');
    if (holdsBooking) markPaymentFailed(bookingId);
  };

  const retry = () => {
    setSecondsLeft(PROMPT_TIMEOUT_MS / 1000);
    setStatus('pending');
    // Re-runs the intent effect: the same idempotency key resumes the open attempt.
    setAttempt((current) => current + 1);
  };

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.25] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });

  return (
    <View style={styles.screen}>
      <TopBar
        title={
          isTip
            ? 'Tip'
            : isDeposit && !fromPayments
              ? 'Pay deposit'
              : isBalancePayment
                ? 'Pay balance'
                : 'Payment'
        }
        onBack={stop}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close payment"
            hitSlop={8}
            onPress={stop}
            style={styles.close}>
            <X size={22} color={colors.text} strokeWidth={2} />
          </Pressable>
        }
      />

      <View style={styles.content}>
        {status === 'approved' ? (
          <>
            <View style={styles.successRing}>
              <Animated.View style={{ transform: [{ scale: tick }] }}>
                <View style={styles.successCircle}>
                  {isTip ? (
                    <Heart size={50} color={colors.surface} strokeWidth={2.2} />
                  ) : (
                    <ShieldCheck size={54} color={colors.surface} strokeWidth={2.4} />
                  )}
                </View>
              </Animated.View>
            </View>
            <Text style={styles.title} maxFontSizeMultiplier={1.3}>
              {isTip ? 'Tip sent' : 'Payment approved'}
            </Text>
            <Text style={styles.body} maxFontSizeMultiplier={1.3}>
              {isTip
                ? `${ugx(amount)} tip sent to your cleaner. Taking you home…`
                : isDeposit && !fromPayments
                  ? `${ugx(amount)} deposit received. Taking you back to your booking…`
                  : isBalancePayment
                    ? `${ugx(amount)} paid. Taking you to your receipt…`
                  : `${ugx(amount)} paid${
                      saveNewCard ? ` · Visa ending ${demoNewCard.last4} saved` : ''
                    }. Taking you to your confirmation…`}
            </Text>
          </>
        ) : status === 'failed' ? (
          <>
            <View style={styles.failureCircle}>
              <AlertTriangle size={48} color={colors.error} strokeWidth={2} />
            </View>
            <Text style={styles.title} maxFontSizeMultiplier={1.3}>
              Payment not completed
            </Text>
            <Text style={styles.body} maxFontSizeMultiplier={1.3}>
              {isTip
                ? 'Your tip was not sent. No money left your account and your review is still saved.'
                : isBalancePayment
                  ? 'No money left your account. The payment was not recorded, so your balance is unchanged. Try again.'
                  : `No money left your account. Booking ${bookingId} is held for 30 minutes, then cancelled automatically.`}
            </Text>

            {isTip || isBalancePayment ? null : (
              <View style={styles.holdNote}>
                <Text style={styles.holdText} maxFontSizeMultiplier={1.3}>
                  Try again now, or go back and choose another method. Your booking details are
                  saved for the rest of the hold.
                </Text>
              </View>
            )}

            <Button label="Try again" onPress={retry} />
            <Button
              label={
                isTip ? 'Back to review' : fromCheckout ? 'Back to payment options' : 'Use another method'
              }
              variant="secondary"
              onPress={anotherMethod}
            />
            {support.phone ? (
              <Button
                label={`Call us on ${support.phone.display}`}
                variant="secondary"
                icon={Phone}
                onPress={async () => {
                  try {
                    await Linking.openURL(support.phone!.href);
                  } catch {
                    Alert.alert("Couldn't open your phone app", 'Copy the number instead?', [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Copy number',
                        onPress: () => void Clipboard.setStringAsync(support.phone!.display),
                      },
                    ]);
                  }
                }}
              />
            ) : null}
            <Button
              label="Contact support"
              variant="ghost"
              onPress={() =>
                router.push({
                  pathname: '/help/contact',
                  params: bookingId ? { bookingId } : undefined,
                } as never)
              }
            />
            <Text style={styles.helper} maxFontSizeMultiplier={1.3}>
              {isTip
                ? `Tip for booking ${bookingId}.`
                : isBalancePayment
                  ? 'Your saved payment methods are unchanged.'
                  : `Booking ${bookingId}.`}
            </Text>
          </>
        ) : (
          <>
            <View style={styles.illustration}>
              <Animated.View
                style={[
                  styles.pulseRing,
                  { transform: [{ scale: ringScale }], opacity: ringOpacity },
                ]}
              />
              <View style={styles.iconCircle}>
                {isCard ? (
                  <CreditCard size={46} color={colors.surface} strokeWidth={2} />
                ) : (
                  <Smartphone size={46} color={colors.surface} strokeWidth={2} />
                )}
              </View>
            </View>

            <Text style={styles.title} maxFontSizeMultiplier={1.3}>
              {phase === 'hosted'
                ? 'Complete the payment in your browser'
                : isCard
                  ? `Confirming your ${isTip ? 'tip' : 'card payment'}…`
                  : `Approve the ${isTip ? 'tip' : 'payment'} on your phone`}
            </Text>

            <Text style={styles.body} maxFontSizeMultiplier={1.3}>
              {phase === 'hosted'
                ? `Paying ${ugx(amount)} on the secure provider page.`
                : isCard
                  ? `We're confirming ${ugx(amount)} on your ${
                      last4 === 'new' ? 'new Visa card' : `Visa ending ${last4}`
                    }.`
                  : `We sent a prompt to ${maskedPhone(phone)} for ${ugx(amount)}.`}
            </Text>

            {phase === 'demo' ? (
              <Text style={styles.countdown} maxFontSizeMultiplier={1.2}>
                {minutes}:{seconds}
              </Text>
            ) : null}

            {phase === 'hosted' ? (
              <>
                {instructions ? (
                  <View style={styles.steps}>
                    <Text style={styles.step} maxFontSizeMultiplier={1.3}>
                      {instructions}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.steps}>
                  <Text style={styles.step} maxFontSizeMultiplier={1.3}>
                    Pay with card or mobile money on the secure Pesapal page.
                  </Text>
                  <Text style={styles.step} maxFontSizeMultiplier={1.3}>
                    Then come back here — this screen updates on its own.
                  </Text>
                </View>
                {hostedUrl ? (
                  <Button
                    label="Reopen payment page"
                    variant="secondary"
                    onPress={() => void Linking.openURL(hostedUrl)}
                  />
                ) : null}
              </>
            ) : isCard ? (
              <View style={styles.steps}>
                <Lock size={18} color={colors.green700} strokeWidth={2} />
                <Text style={styles.stepsText} maxFontSizeMultiplier={1.3}>
                  Your bank may ask you to approve this payment with 3-D Secure. Keep this
                  screen open.
                </Text>
              </View>
            ) : (
              <View style={styles.steps}>
                <Text style={styles.step} maxFontSizeMultiplier={1.3}>
                  1. Check your phone for the prompt
                </Text>
                <Text style={styles.step} maxFontSizeMultiplier={1.3}>
                  2. Enter your mobile money PIN
                </Text>
                <Text style={styles.step} maxFontSizeMultiplier={1.3}>
                  3. Wait here for confirmation
                </Text>
              </View>
            )}

            {phase === 'demo' ? (
              <View style={styles.demo}>
                <Text style={styles.demoText} maxFontSizeMultiplier={1.3}>
                  Demo build: the provider approval is simulated after a few seconds.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Simulate a failed payment"
                  hitSlop={8}
                  onPress={decline}>
                  <Text style={styles.demoLink} maxFontSizeMultiplier={1.3}>
                    Simulate a failed payment
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <Button
              label={isTip ? 'Cancel tip' : 'Use another method'}
              variant="secondary"
              onPress={() => router.back()}
            />
            <Text style={styles.helper} maxFontSizeMultiplier={1.3}>
              {isTip ? `Tip for booking ${bookingId}.` : `Booking ${bookingId} is saved while you pay.`}
            </Text>
          </>
        )}
      </View>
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
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
    paddingHorizontal: space[6],
    paddingBottom: space[8],
  },
  illustration: {
    width: 140,
    height: 140,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 2,
    borderColor: colors.green500,
  },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.green500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successRing: {
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 6,
    borderColor: colors.yellow500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successCircle: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: colors.green500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...text.h2, textAlign: 'center' },
  body: { ...text.bodyM, textAlign: 'center', color: colors.textMuted },
  countdown: {
    fontFamily: font.poppinsSemi,
    fontSize: 22,
    lineHeight: 28,
    color: colors.green700,
    fontVariant: ['tabular-nums'],
  },
  steps: {
    alignSelf: 'stretch',
    gap: space[2],
    padding: space[4],
    borderRadius: radius.card,
    backgroundColor: colors.green50,
  },
  stepsText: { ...text.caption, color: colors.green900 },
  step: { ...text.bodyM, fontSize: 14 },
  demo: {
    alignSelf: 'stretch',
    gap: space[2],
    padding: space[3],
    borderRadius: radius.input,
    backgroundColor: colors.infoBg,
  },
  demoText: { ...text.caption, color: colors.text },
  demoLink: {
    ...text.caption,
    color: colors.green700,
    fontFamily: font.bodySemi,
    textDecorationLine: 'underline',
  },
  failureCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.errorBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  holdNote: {
    alignSelf: 'stretch',
    padding: space[3],
    borderRadius: radius.input,
    backgroundColor: colors.warningBg,
  },
  holdText: { ...text.caption, color: colors.text },
  helper: { ...text.caption, textAlign: 'center' },
});
