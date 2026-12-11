import { router, useLocalSearchParams, type Href } from 'expo-router';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  ChevronRight,
  Plus,
  ReceiptText,
  Search,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { AddMethodSheet } from '@/components/wallet/add-method-sheet';
import { PaymentMethodSheet, type BalancePaymentSelection } from '@/components/wallet/payment-method-sheet';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChip } from '@/components/ui/filter-chip';
import { Input } from '@/components/ui/input';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { Skeleton } from '@/components/ui/skeleton';
import { TopBar } from '@/components/ui/top-bar';
import { savedCardLabel, type SavedCard, type SavedMobileMoney } from '@/config/payments';
import { paymentMethodLabel } from '@/lib/booking-policy';
import {
  accountBalanceBookings,
  activeFilterCount,
  balanceDueBookings,
  defaultTransactionQuery,
  queryTransactions,
  totalAccountBalance,
  totalBalanceDue,
  transactionFilters,
  walletTransactions,
  type TransactionQuery,
  type WalletTransaction,
} from '@/lib/wallet';
import {
  useBookings,
  useBookingsHydrated,
  type SavedBooking,
} from '@/store/bookings';
import {
  addCard,
  addMobileMoney,
  removePaymentMethod,
  usePaymentMethodsHydrated,
  useSavedCards,
  useSavedMobileMoney,
} from '@/store/payment-methods';
import { colors, font, radius, shadow, space, text } from '@/theme';
import { maskPhone, ugx } from '@/utils/format';

const dateTimeLabel = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const methodCaption = (method?: string): string =>
  method ? paymentMethodLabel(method) : 'Payment method';

const methodOptions: { id: TransactionQuery['method']; label: string }[] = [
  { id: 'all', label: 'All methods' },
  { id: 'mtn_momo', label: 'MTN Mobile Money' },
  { id: 'airtel_money', label: 'Airtel Money' },
  { id: 'visa_card', label: 'Visa' },
  { id: 'cash', label: 'Cash' },
];

const periodOptions: { id: TransactionQuery['period']; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'month', label: 'This month' },
];

const directionOptions: { id: TransactionQuery['direction']; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'in', label: 'Money in' },
  { id: 'out', label: 'Money out' },
];

const sortOptions: { id: TransactionQuery['sort']; label: string }[] = [
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'amount', label: 'Highest amount' },
];

type PayAction =
  | { kind: 'booking'; booking: SavedBooking }
  | { kind: 'account'; amount: number; bookingIds: string[] };


function MethodRow({
  icon,
  title,
  caption,
  onRemove,
}: {
  icon: LucideIcon;
  title: string;
  caption: string;
  onRemove: () => void;
}) {
  const Icon = icon;
  return (
    <View style={styles.methodRow}>
      <View style={styles.methodIconTile}>
        <Icon size={20} color={colors.green700} strokeWidth={2} />
      </View>
      <View style={styles.methodCopy}>
        <Text style={styles.methodTitle} maxFontSizeMultiplier={1.3}>
          {title}
        </Text>
        <Text style={styles.methodCaption} maxFontSizeMultiplier={1.2}>
          {caption}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ${title}`}
        hitSlop={8}
        onPress={onRemove}
        style={styles.removeButton}>
        <Trash2 size={16} color={colors.error} strokeWidth={2} />
        <Text style={styles.removeText} maxFontSizeMultiplier={1.2}>
          Remove
        </Text>
      </Pressable>
    </View>
  );
}

function TxIcon({ tx }: { tx: WalletTransaction }) {
  let Icon: LucideIcon = CreditCard;
  let bg: string = colors.green50;
  let fg: string = colors.green700;

  if (tx.kind === 'refund') {
    Icon = ArrowDownLeft;
    bg = colors.successBg;
    fg = colors.success;
  } else if (tx.kind === 'cash') {
    Icon = Banknote;
    bg = colors.yellow50;
    fg = colors.yellow800;
  } else if (tx.kind === 'deposit') {
    Icon = ArrowUpRight;
    bg = colors.infoBg;
    fg = colors.info;
  } else {
    Icon = Wallet;
    bg = colors.green50;
    fg = colors.green700;
  }

  return (
    <View style={[styles.txIcon, { backgroundColor: bg }]}>
      <Icon size={20} color={fg} strokeWidth={2} />
    </View>
  );
}

function TransactionRow({ tx }: { tx: WalletTransaction }) {
  const caption = tx.cashConfirmed
    ? 'Cash · confirmed by cleaner'
    : `${dateTimeLabel(tx.atISO)} · ${methodCaption(tx.method)}`;
  const amountLabel = tx.direction === 'in' ? `+${ugx(tx.amount)}` : ugx(tx.amount);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${tx.title}. ${caption}. ${amountLabel}. Open receipt`}
      onPress={() => router.push(`/booking/${tx.bookingId}/receipt` as Href)}
      style={styles.txRow}>
      <TxIcon tx={tx} />
      <View style={styles.txBody}>
        <Text style={styles.txTitle} maxFontSizeMultiplier={1.3} numberOfLines={1}>
          {tx.title}
        </Text>
        <Text style={styles.txCaption} maxFontSizeMultiplier={1.2} numberOfLines={1}>
          {caption}
        </Text>
      </View>
      <Text
        style={[styles.txAmount, tx.direction === 'in' && styles.txAmountIn]}
        maxFontSizeMultiplier={1.2}>
        {amountLabel}
      </Text>
    </Pressable>
  );
}

function LoadingState() {
  return (
    <View style={styles.loading}>
      <Skeleton style={styles.skeletonCard} />
      <Skeleton style={styles.skeletonList} />
      <Skeleton style={styles.skeletonList} />
    </View>
  );
}

/** P27b Payments and wallet. All data is derived from local booking records. */
export default function PaymentsScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    focus?: string;
    reopen?: string;
    kind?: string;
    bookingId?: string;
    bookingIds?: string;
    amount?: string;
    banner?: string;
    receiptId?: string;
  }>();
  const focus = typeof params.focus === 'string' ? params.focus : undefined;
  const bookings = useBookings();
  const bookingsHydrated = useBookingsHydrated();
  const methodsHydrated = usePaymentMethodsHydrated();
  const cards = useSavedCards();
  const mobileMoney = useSavedMobileMoney();

  const [query, setQuery] = useState<TransactionQuery>(defaultTransactionQuery);
  const [draftQuery, setDraftQuery] = useState<TransactionQuery>(defaultTransactionQuery);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [banner, setBanner] = useState(params.banner === 'balance-paid');
  const receiptBookingId = typeof params.receiptId === 'string' ? params.receiptId : undefined;
  const [addOpen, setAddOpen] = useState(false);
  // A failed balance payment returns here with reopen=1 so the drawer opens again.
  const [payAction, setPayAction] = useState<PayAction | null>(() => {
    if (params.reopen !== '1') return null;
    if (params.kind === 'balance') {
      const bookingId = typeof params.bookingId === 'string' ? params.bookingId : undefined;
      const booking = bookings.find((item) => item.id === bookingId);
      return booking && booking.balance > 0 ? { kind: 'booking', booking } : null;
    }
    if (params.kind === 'account') {
      const amount = Number(params.amount) || 0;
      const bookingIds =
        typeof params.bookingIds === 'string'
          ? params.bookingIds.split(',').filter(Boolean)
          : [];
      return amount > 0 && bookingIds.length > 0
        ? { kind: 'account', amount, bookingIds }
        : null;
    }
    return null;
  });
  const [removeTarget, setRemoveTarget] = useState<{ id: string; label: string } | null>(null);
  const scrollRef = useRef<KeyboardAwareScrollViewRef | null>(null);
  const [focusY, setFocusY] = useState<number | null>(null);
  const [highlight, setHighlight] = useState(false);

  const dueBookings = useMemo(() => balanceDueBookings(bookings), [bookings]);
  const dueTotal = useMemo(() => totalBalanceDue(bookings), [bookings]);
  const owedBookings = useMemo(() => accountBalanceBookings(bookings), [bookings]);
  const owedTotal = useMemo(() => totalAccountBalance(bookings), [bookings]);
  const transactions = useMemo(() => walletTransactions(bookings), [bookings]);
  const filteredTransactions = useMemo(
    () => queryTransactions(transactions, query),
    [transactions, query],
  );
  const filterCount = activeFilterCount(query);
  const searching = query.text.trim().length > 0;

  // Search is debounced so every keystroke does not re-sort the whole ledger.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery((current) =>
        current.text === searchText ? current : { ...current, text: searchText },
      );
    }, 200);
    return () => clearTimeout(timer);
  }, [searchText]);

  const openFilters = () => {
    setDraftQuery(query);
    setFiltersOpen(true);
  };

  const hydrated = bookingsHydrated && methodsHydrated;

  // Home's "Pay" opens this screen with focus=balance-due: scroll the outstanding card into
  // view and ring it briefly so the reason for the visit is obvious.
  useEffect(() => {
    if (!hydrated || focus !== 'balance-due' || focusY === null) return;
    const scroll = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: Math.max(focusY - space[3], 0), animated: true });
      setHighlight(true);
    }, 150);
    const clear = setTimeout(() => setHighlight(false), 3000);
    return () => {
      clearTimeout(scroll);
      clearTimeout(clear);
    };
  }, [hydrated, focus, focusY]);

  const confirmRemove = (id: string, label: string) => {
    setRemoveTarget({ id, label });
  };

  useEffect(() => {
    if (!hydrated || params.reopen !== '1') return;
    router.replace('/profile/payments' as Href);
  }, [hydrated, params.reopen]);

  const onContinue = (selection: BalancePaymentSelection) => {
    if (!payAction) return;
    const base = {
      // Whatever the customer typed in the drawer, not the balance it opened with.
      amount: String(selection.amount),
      method: selection.method,
      phone: selection.phone ?? '',
      last4: selection.last4 ?? 'new',
      saveNumber: selection.saveNumber ? '1' : '0',
      saveCard: selection.saveCard ? '1' : '0',
    };

    if (payAction.kind === 'booking') {
      // A full amount clears the booking; anything smaller is a part-payment and is
      // recorded as a deposit row, exactly like the booking detail's Pay balance flow.
      const kind = selection.amount >= payAction.booking.balance ? 'balance' : 'deposit';
      router.push({
        pathname: '/payment/[id]',
        params: {
          id: payAction.booking.id,
          bookingId: payAction.booking.id,
          kind,
          // A part-payment is recorded as a deposit, but this is still the wallet's Pay
          // balance flow, so the processing screen returns here afterwards.
          from: 'payments',
          ...base,
        },
      } as never);
    } else {
      router.push({
        pathname: '/payment/[id]',
        params: {
          id: `account-${Date.now()}`,
          kind: 'account',
          bookingIds: payAction.bookingIds.join(','),
          ...base,
        },
      } as never);
    }
    setPayAction(null);
  };

  const paySheetTitle = payAction?.kind === 'booking' ? 'Pay balance' : 'Pay account balance';
  const paySheetSubtitle =
    payAction?.kind === 'booking'
      ? `${payAction.booking.serviceName} · ${payAction.booking.id}`
      : owedBookings.length > 1
        ? `${owedBookings.length} late fees`
        : 'Cash late fee';
  const paySheetAmount =
    payAction?.kind === 'booking' ? payAction.booking.balance : (payAction?.amount ?? 0);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <TopBar title="Payments and wallet" />
      {!hydrated ? (
        <LoadingState />
      ) : (
                  <KeyboardScreen
          scrollRef={scrollRef}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space[6] }]}>
          {banner ? (
            <View style={styles.successBanner}>
              <CheckCircle2 size={20} color={colors.success} strokeWidth={2} />
              <View style={styles.successCopy}>
                <Text style={styles.successText} maxFontSizeMultiplier={1.3}>
                  Balance paid. Receipt available.
                </Text>
                {receiptBookingId ? (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel="View the receipt"
                    hitSlop={8}
                    onPress={() => router.push(`/booking/${receiptBookingId}/receipt` as Href)}>
                    <Text style={styles.successLink} maxFontSizeMultiplier={1.2}>
                      View receipt
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss message"
                hitSlop={8}
                onPress={() => setBanner(false)}>
                <X size={18} color={colors.textMuted} strokeWidth={2} />
              </Pressable>
            </View>
          ) : null}

          {dueBookings.length > 0 ? (
            <View
              accessibilityLabel={highlight ? 'Balance due, highlighted' : undefined}
              onLayout={(event) => setFocusY(event.nativeEvent.layout.y)}
              style={[styles.balanceCard, highlight && styles.balanceCardFocus]}>
              <View style={styles.balanceHeader}>
                <View style={styles.balanceHeaderCopy}>
                  <Text style={styles.balanceKicker} maxFontSizeMultiplier={1.2}>
                    Balance due
                  </Text>
                  <Text style={styles.balanceAmount} maxFontSizeMultiplier={1.2}>
                    {ugx(dueTotal)}
                  </Text>
                </View>
                <View style={styles.balanceIcon}>
                  <ReceiptText size={22} color={colors.warning} strokeWidth={2} />
                </View>
              </View>
              <Text style={styles.balanceBody} maxFontSizeMultiplier={1.3}>
                Settle the amount left after your deposits. Cash is never collected in the app.
              </Text>
              <View style={styles.dueList}>
                {dueBookings.map((booking) => (
                  <View key={booking.id} style={styles.dueRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open receipt for ${booking.serviceName}`}
                      onPress={() => router.push(`/booking/${booking.id}/receipt` as Href)}
                      style={styles.dueCopy}>
                      <Text style={styles.dueTitle} maxFontSizeMultiplier={1.3} numberOfLines={1}>
                        {booking.serviceName}
                      </Text>
                      <Text style={styles.dueMeta} maxFontSizeMultiplier={1.2} numberOfLines={1}>
                        {booking.id} · {ugx(booking.balance)} due
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Pay ${ugx(booking.balance)} for ${booking.serviceName}`}
                      onPress={() => setPayAction({ kind: 'booking', booking })}
                      style={styles.payChip}>
                      <Text style={styles.payChipText} maxFontSizeMultiplier={1.2}>
                        Pay
                      </Text>
                      <ChevronRight size={14} color={colors.green700} strokeWidth={2} />
                    </Pressable>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
              Methods
            </Text>
            <View style={styles.methodsCard}>
              {cards.length === 0 && mobileMoney.length === 0 ? (
                <View style={styles.emptyMethods}>
                  <Text style={styles.emptyMethodsText} maxFontSizeMultiplier={1.3}>
                    No saved methods yet. Add a card or Mobile Money number for faster checkout.
                  </Text>
                </View>
              ) : null}

              {cards.map((card: SavedCard) => (
                <MethodRow
                  key={card.id}
                  icon={CreditCard}
                  title={savedCardLabel(card)}
                  caption={`Expires ${card.expiry}`}
                  onRemove={() => confirmRemove(card.id, savedCardLabel(card))}
                />
              ))}

              {mobileMoney.map((method: SavedMobileMoney) => (
                <MethodRow
                  key={method.id}
                  icon={Smartphone}
                  title={`${method.provider} Mobile Money`}
                  caption={maskPhone(method.phone)}
                  onRemove={() =>
                    confirmRemove(method.id, `${method.provider} ${maskPhone(method.phone)}`)
                  }
                />
              ))}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add payment method"
                onPress={() => setAddOpen(true)}
                style={styles.addRow}>
                <View style={styles.addIcon}>
                  <Plus size={18} color={colors.green700} strokeWidth={2.5} />
                </View>
                <Text style={styles.addText} maxFontSizeMultiplier={1.3}>
                  Add method
                </Text>
              </Pressable>
            </View>
            <Text style={styles.cashCaption} maxFontSizeMultiplier={1.2}>
              Cash is paid to your cleaner after the service.
            </Text>
          </View>

          {owedTotal > 0 ? (
            <View style={styles.accountCard}>
              <View style={styles.balanceHeader}>
                <View style={styles.balanceHeaderCopy}>
                  <Text style={styles.accountKicker} maxFontSizeMultiplier={1.2}>
                    Account balance
                  </Text>
                  <Text style={styles.accountAmount} maxFontSizeMultiplier={1.2}>
                    {ugx(owedTotal)}
                  </Text>
                </View>
                <View style={styles.accountIcon}>
                  <Wallet size={22} color={colors.error} strokeWidth={2} />
                </View>
              </View>
              <Text style={styles.accountBody} maxFontSizeMultiplier={1.3}>
                Cash late fees charged to your account. New bookings are blocked until it is cleared.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Pay account balance of ${ugx(owedTotal)}`}
                onPress={() =>
                  setPayAction({
                    kind: 'account',
                    amount: owedTotal,
                    bookingIds: owedBookings.map((booking) => booking.id),
                  })
                }
                style={styles.payNowButton}>
                <Text style={styles.payNowText} maxFontSizeMultiplier={1.2}>
                  Pay now
                </Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.3}>
              Transactions
            </Text>
            <View style={styles.searchRow}>
              <Input
                containerStyle={styles.searchField}
                leftIcon={Search}
                placeholder="Search service, booking or amount"
                value={searchText}
                onChangeText={setSearchText}
                returnKeyType="search"
                accessibilityLabel="Search transactions"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  filterCount > 0 ? `Filters, ${filterCount} active` : 'Filters'
                }
                onPress={openFilters}
                style={[styles.filtersButton, filterCount > 0 && styles.filtersButtonActive]}>
                <SlidersHorizontal size={18} color={colors.green700} strokeWidth={2} />
                {filterCount > 0 ? (
                  <View style={styles.filtersBadge}>
                    <Text style={styles.filtersBadgeText} maxFontSizeMultiplier={1.2}>
                      {filterCount}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filters}>
              {transactionFilters.map((item) => (
                <FilterChip
                  key={item.id}
                  label={item.label}
                  selected={query.kind === item.id}
                  onPress={() => setQuery((current) => ({ ...current, kind: item.id }))}
                />
              ))}
            </ScrollView>

            {transactions.length > 0 ? (
              <Text style={styles.resultLine} maxFontSizeMultiplier={1.2}>
                {filteredTransactions.length === 0
                  ? 'No transactions match'
                  : `${filteredTransactions.length} transaction${filteredTransactions.length === 1 ? '' : 's'}`}
              </Text>
            ) : null}

            {transactions.length === 0 ? (
              <View style={styles.emptyTxWrap}>
                <EmptyState
                  icon={ReceiptText}
                  title="No transactions yet"
                  body="Deposits, balances, cash payments and refunds will appear here after you book a service."
                />
              </View>
            ) : filteredTransactions.length === 0 ? (
              <View style={styles.emptyFilter}>
                <Text style={styles.emptyFilterText} maxFontSizeMultiplier={1.3}>
                  No transactions match
                  {searching ? ` “${query.text.trim()}”` : ' these filters'}.
                </Text>
                <Button
                  label="Clear filters"
                  variant="ghost"
                  onPress={() => {
                    setSearchText('');
                    setQuery(defaultTransactionQuery);
                  }}
                />
              </View>
            ) : (
              <View style={styles.txList}>
                {filteredTransactions.map((tx) => (
                  <TransactionRow key={tx.id} tx={tx} />
                ))}
              </View>
            )}
          </View>
        </KeyboardScreen>
      )}

      <AddMethodSheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        onAddMobileMoney={(provider, phone) => addMobileMoney(provider, phone)}
        onAddCard={(last4, expiry) => addCard(last4, expiry)}
      />
      <BottomSheet
        visible={filtersOpen}
        onDismiss={() => setFiltersOpen(false)}
        title="Filters"
        subtitle="Method, period, direction and sort combine with the chips and search."
        contentContainerStyle={styles.filtersContent}
        footer={
          <View style={styles.filtersFooter}>
            <Button
              label="Show results"
              onPress={() => {
                setQuery(draftQuery);
                setFiltersOpen(false);
              }}
              style={styles.fullWidth}
            />
            <Button
              label="Reset"
              variant="ghost"
              onPress={() =>
                setDraftQuery({ ...defaultTransactionQuery, kind: draftQuery.kind })
              }
            />
          </View>
        }>
        {[
          {
            title: 'Method',
            options: methodOptions,
            selected: draftQuery.method,
            select: (id: TransactionQuery['method']) =>
              setDraftQuery((current) => ({ ...current, method: id })),
          },
          {
            title: 'Period',
            options: periodOptions,
            selected: draftQuery.period,
            select: (id: TransactionQuery['period']) =>
              setDraftQuery((current) => ({ ...current, period: id })),
          },
          {
            title: 'Direction',
            options: directionOptions,
            selected: draftQuery.direction,
            select: (id: TransactionQuery['direction']) =>
              setDraftQuery((current) => ({ ...current, direction: id })),
          },
          {
            title: 'Sort',
            options: sortOptions,
            selected: draftQuery.sort,
            select: (id: TransactionQuery['sort']) =>
              setDraftQuery((current) => ({ ...current, sort: id })),
          },
        ].map((group) => (
          <View key={group.title} style={styles.filterGroup}>
            <Text style={styles.filterGroupTitle} maxFontSizeMultiplier={1.2}>
              {group.title}
            </Text>
            <View style={styles.filterChips}>
              {group.options.map((option) => (
                <FilterChip
                  key={option.id}
                  label={option.label}
                  selected={group.selected === option.id}
                  onPress={() => group.select(option.id as never)}
                />
              ))}
            </View>
          </View>
        ))}
      </BottomSheet>
      <PaymentMethodSheet
        visible={payAction !== null}
        title={paySheetTitle}
        subtitle={paySheetSubtitle}
        amount={paySheetAmount}
        // One booking's balance can be paid in any amount; the late-fee account balance
        // is cleared as a whole. Same editable field as the booking detail drawer.
        editableAmount={payAction?.kind === 'booking'}
        maxAmount={paySheetAmount}
        onClose={() => setPayAction(null)}
        onContinue={onContinue}
      />
      <BottomSheet
        visible={removeTarget !== null}
        onDismiss={() => setRemoveTarget(null)}
        title="Remove this method?"
        contentContainerStyle={styles.confirmContent}>
        <Text style={styles.confirmBody} maxFontSizeMultiplier={1.3}>
          {removeTarget?.label} will no longer appear at checkout on this device.
        </Text>
        <Button
          label="Remove method"
          variant="destructive"
          onPress={() => {
            if (removeTarget) removePaymentMethod(removeTarget.id);
            setRemoveTarget(null);
          }}
          style={styles.fullWidth}
        />
        <Button label="Keep method" variant="ghost" onPress={() => setRemoveTarget(null)} />
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space[4], paddingTop: space[3], gap: space[5] },
  loading: { padding: space[4], gap: space[3] },
  skeletonCard: { height: 160, borderRadius: radius.card },
  skeletonList: { height: 72, borderRadius: radius.card },
  balanceCard: {
    borderRadius: radius.card,
    backgroundColor: colors.warningBg,
    padding: space[4],
    gap: space[3],
    ...shadow.card,
  },
  balanceCardFocus: { borderWidth: 2, borderColor: colors.green700 },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    padding: space[3],
    borderRadius: radius.tile,
    backgroundColor: colors.successBg,
  },
  successCopy: { flex: 1, gap: 2 },
  successText: { ...text.bodyM, color: colors.success },
  successLink: { ...text.caption, color: colors.success, textDecorationLine: 'underline' },
  balanceHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  balanceHeaderCopy: { flex: 1, gap: 2 },
  balanceKicker: {
    ...text.caption,
    color: colors.yellow800,
    fontFamily: font.bodySemi,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  balanceAmount: { fontFamily: font.poppinsBold, fontSize: 28, lineHeight: 34, color: colors.text },
  balanceIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.tile,
    backgroundColor: 'rgba(255,255,255,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceBody: { ...text.caption, color: colors.text },
  dueList: { gap: space[2] },
  dueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(138,109,0,0.18)',
  },
  dueCopy: { flex: 1, gap: 1 },
  dueTitle: { ...text.bodyM, fontFamily: font.bodySemi },
  dueMeta: { ...text.caption, color: colors.textMuted },
  payChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  payChipText: { ...text.caption, fontFamily: font.bodySemi, color: colors.green700 },
  accountCard: {
    borderRadius: radius.card,
    backgroundColor: colors.errorBg,
    padding: space[4],
    gap: space[3],
  },
  accountKicker: {
    ...text.caption,
    color: colors.error,
    fontFamily: font.bodySemi,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  accountAmount: { fontFamily: font.poppinsBold, fontSize: 28, lineHeight: 34, color: colors.error },
  accountIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.tile,
    backgroundColor: 'rgba(255,255,255,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountBody: { ...text.caption, color: colors.text },
  payNowButton: {
    alignSelf: 'flex-start',
    height: 44,
    paddingHorizontal: space[4],
    borderRadius: radius.button,
    backgroundColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  payNowText: { ...text.button, color: colors.surface },
  section: { gap: space[2] },
  sectionTitle: { ...text.h3 },
  methodsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[2],
    gap: space[1],
    ...shadow.card,
  },
  emptyMethods: { padding: space[3] },
  emptyMethodsText: { ...text.caption, color: colors.textMuted },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 64,
    paddingHorizontal: space[2],
  },
  methodIconTile: {
    width: 40,
    height: 40,
    borderRadius: radius.tile,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodCopy: { flex: 1, gap: 1 },
  methodTitle: { ...text.bodyM, fontFamily: font.bodySemi },
  methodCaption: { ...text.caption, color: colors.textMuted },
  removeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: space[1],
  },
  removeText: { ...text.caption, color: colors.error, fontFamily: font.bodySemi },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 56,
    paddingHorizontal: space[2],
    marginTop: space[1],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  addIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { ...text.bodyM, color: colors.green700, fontFamily: font.bodySemi },
  cashCaption: { ...text.caption, color: colors.textMuted },
  filters: { gap: space[2], paddingVertical: space[1] },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  searchField: { flex: 1 },
  filtersButton: {
    width: 52,
    height: 52,
    borderRadius: radius.button,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filtersButtonActive: { borderColor: colors.green500, backgroundColor: colors.green50 },
  filtersBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.green500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filtersBadgeText: { fontFamily: font.bodySemi, fontSize: 11, color: colors.surface },
  resultLine: { ...text.caption, color: colors.textMuted },
  filtersContent: { paddingHorizontal: space[4], paddingTop: space[2], gap: space[4] },
  filtersFooter: { paddingHorizontal: space[4], paddingTop: space[2], gap: space[1] },
  filterGroup: { gap: space[2] },
  filterGroupTitle: { ...text.bodyM, fontFamily: font.bodySemi },
  filterChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  txList: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    overflow: 'hidden',
    ...shadow.card,
  },
  txRow: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  txIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txBody: { flex: 1, gap: 1 },
  txTitle: { ...text.bodyM, fontFamily: font.bodySemi },
  txCaption: { ...text.caption, color: colors.textMuted },
  txAmount: {
    ...text.bodyM,
    fontFamily: font.bodySemi,
    fontVariant: ['tabular-nums'],
    color: colors.text,
  },
  txAmountIn: { color: colors.success },
  emptyTxWrap: { marginTop: space[2] },
  emptyFilter: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    alignItems: 'center',
    ...shadow.card,
  },
  emptyFilterText: { ...text.caption, color: colors.textMuted },
  confirmContent: { paddingHorizontal: space[4], paddingTop: space[3], gap: space[3] },
  confirmBody: { ...text.bodyM, color: colors.textMuted },
  fullWidth: { alignSelf: 'stretch' },
});
