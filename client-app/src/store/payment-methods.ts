import { useSyncExternalStore } from 'react';

import {
  savedCards as seedCards,
  savedMobileMoney as seedMobileMoney,
  type SavedCard,
  type SavedMobileMoney,
} from '@/config/payments';
import { readAccountCache, registerAccountCacheReset, writeAccountCache } from '@/lib/account-cache';
import { networkOfNumber, toStoredMomo, validateMomo, type MomoNetwork } from '@/lib/momo';
import { hasApiBaseUrl } from '@/lib/config';
import {
  fetchWalletNumbers,
  addWalletNumber,
  removeWalletNumber,
} from '@/lib/api/wallet';

const STORAGE_KEY = 'gabfix.payment-methods.v1';

type PaymentMethodsState = {
  cards: SavedCard[];
  mobileMoney: SavedMobileMoney[];
  hydrated: boolean;
};

let state: PaymentMethodsState = {
  cards: seedCards,
  mobileMoney: seedMobileMoney,
  hydrated: false,
};

const listeners = new Set<() => void>();

const getState = () => state;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const persist = (cards: SavedCard[], mobileMoney: SavedMobileMoney[]) => {
  void writeAccountCache(STORAGE_KEY, { cards, mobileMoney });
};

const setMethods = (cards: SavedCard[], mobileMoney: SavedMobileMoney[]) => {
  state = { ...state, cards, mobileMoney };
  listeners.forEach((listener) => listener());
  persist(cards, mobileMoney);
};

const isCard = (value: unknown): value is SavedCard => {
  const card = value as SavedCard | null;
  return Boolean(card && card.id && card.last4 && card.expiry);
};

const providerNetwork = (provider: SavedMobileMoney['provider']): MomoNetwork =>
  provider === 'MTN' ? 'mtn_momo' : 'airtel_money';

const isMobileMoney = (value: unknown): value is SavedMobileMoney => {
  const method = value as SavedMobileMoney | null;
  if (
    !method ||
    !method.id ||
    !method.phone ||
    (method.provider !== 'MTN' && method.provider !== 'Airtel')
  ) {
    return false;
  }
  const local = `0${String(method.phone).replace(/\D/g, '').replace(/^0/, '')}`.slice(0, 10);
  return validateMomo(providerNetwork(method.provider), local) === null;
};

/** Called once at boot and when the active account changes. */
export async function hydratePaymentMethods(): Promise<void> {
  let cards = seedCards;
  let mobileMoney = seedMobileMoney;
  try {
    const parsed = await readAccountCache<{ cards?: unknown; mobileMoney?: unknown } | null>(STORAGE_KEY);
    if (parsed && Array.isArray(parsed.cards) && Array.isArray(parsed.mobileMoney)) {
      cards = parsed.cards.filter(isCard);
      mobileMoney = parsed.mobileMoney.filter(isMobileMoney);
    }
  } catch {
    cards = seedCards;
    mobileMoney = seedMobileMoney;
  }

  state = { cards, mobileMoney, hydrated: true };
  listeners.forEach((listener) => listener());

  // Refresh from the server in the background so startup is not blocked by the network.
  if (hasApiBaseUrl) {
    void (async () => {
      try {
        const server = await fetchWalletNumbers();
        const updatedMobileMoney = server.map((row) => ({
          id: row.id,
          provider: row.network,
          phone: row.phone.replace(/^0/, ''),
        }));
        state = { ...state, mobileMoney: updatedMobileMoney };
        listeners.forEach((listener) => listener());
        // Persist the merged result.
        void writeAccountCache(STORAGE_KEY, { cards: state.cards, mobileMoney: state.mobileMoney });
      } catch {
        // Keep the cached copy on failure.
      }
    })();
  }
}

const resetPaymentMethods = () => {
  state = { cards: seedCards, mobileMoney: seedMobileMoney, hydrated: false };
  listeners.forEach((listener) => listener());
};

registerAccountCacheReset(resetPaymentMethods);

export function useSavedCards(): SavedCard[] {
  return useSyncExternalStore(subscribe, () => getState().cards, () => getState().cards);
}

export function useSavedMobileMoney(): SavedMobileMoney[] {
  return useSyncExternalStore(
    subscribe,
    () => getState().mobileMoney,
    () => getState().mobileMoney,
  );
}

export function usePaymentMethodsHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => getState().hydrated,
    () => getState().hydrated,
  );
}

export function addCard(last4: string, expiry: string): SavedCard {
  const existing = state.cards.find((item) => item.last4 === last4 && item.expiry === expiry);
  if (existing) return existing;

  const card: SavedCard = {
    id: `card-visa-${Date.now()}`,
    brand: 'Visa',
    last4,
    expiry,
  };
  setMethods([...state.cards, card], state.mobileMoney);
  return card;
}

export function addMobileMoney(
  provider: SavedMobileMoney['provider'],
  phone: string,
): SavedMobileMoney {
  const stored = toStoredMomo(phone.replace(/\D/g, '').slice(-10));
  const existing = state.mobileMoney.find(
    (item) => item.provider === provider && item.phone === stored,
  );
  if (existing) return existing;

  const tempId = `momo-${provider.toLowerCase()}-${Date.now()}`;
  const method: SavedMobileMoney = {
    id: tempId,
    provider,
    phone: stored,
  };
  setMethods(state.cards, [...state.mobileMoney, method]);

  // W6: persist to the server when configured; replace the temp id with the
  // server id once it resolves. Fire and forget so the UI stays synchronous.
  if (hasApiBaseUrl) {
    void addWalletNumber(provider, `0${stored}`)
      .then((row) => {
        const updated = state.mobileMoney.map((m) =>
          m.id === tempId
            ? { id: row.id, provider: row.network, phone: row.phone.replace(/^0/, '') }
            : m,
        );
        setMethods(state.cards, updated);
      })
      .catch(() => {
        // Keep the local copy if the server call fails.
      });
  }

  return method;
}

/**
 * When the active user's phone is an MTN or Airtel number, ensure it is saved as a
 * Mobile Money payment method so it appears in the payment method picker without re-entry.
 * Safe to call on every session start and profile edit; duplicates are ignored.
 */
export function syncProfilePhoneToPaymentMethods(phone: string | undefined): void {
  if (!phone) return;
  const local = `0${phone.replace(/\D/g, '').slice(-10)}`;
  const network = networkOfNumber(local);
  if (!network) return;
  const provider = network === 'mtn_momo' ? 'MTN' : 'Airtel';
  addMobileMoney(provider, local);
}

/** Removes a saved card or Mobile Money number. Cash is never stored here. */
export function removePaymentMethod(id: string): void {
  const cards = state.cards.filter((card) => card.id !== id);
  const mobileMoney = state.mobileMoney.filter((method) => method.id !== id);
  if (cards.length === state.cards.length && mobileMoney.length === state.mobileMoney.length) {
    return;
  }
  setMethods(cards, mobileMoney);

  // W6: delete on the server when the id is a server-side MoMo number.
  if (hasApiBaseUrl && !id.startsWith('momo-') && !id.startsWith('card-')) {
    void removeWalletNumber(id).catch(() => {
      // The local copy is already gone; a failed delete leaves a stale row that
      // will resync on the next hydrate.
    });
  }
}
