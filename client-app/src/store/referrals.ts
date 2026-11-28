import { useSyncExternalStore } from 'react';

import type { Referral } from '@/lib/referral';
import { fetchReferrals, type ReferralCredit } from '@/lib/api/referrals';

type ReferralState = {
  code: string;
  referrals: readonly Referral[];
  credits: readonly ReferralCredit[];
  hydrated: boolean;
};

/**
 * Live referral state. The API is the source of truth once it answers; before
 * that (or with no API configured) the screens fall back to the local code and
 * an empty list rather than seeded demo friends.
 */
let state: ReferralState = { code: '', referrals: [], credits: [], hydrated: false };
const listeners = new Set<() => void>();
let loading = false;

const emit = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const snapshot = () => state;

async function hydrate(force = false): Promise<void> {
  if (loading) return;
  if (state.hydrated && !force) return;
  loading = true;
  try {
    const data = await fetchReferrals();
    if (data) {
      state = {
        code: data.code ?? '',
        referrals: data.referrals ?? [],
        credits: data.credits ?? [],
        hydrated: true,
      };
    } else {
      state = { ...state, hydrated: true };
    }
  } catch {
    state = { ...state, hydrated: true };
  } finally {
    loading = false;
    emit();
  }
}

/** Pull the referral list and credit ledger; call after redeeming a code. */
export function hydrateReferrals(force = true): Promise<void> {
  return hydrate(force);
}

export function useReferrals(): readonly Referral[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot).referrals;
}

export function useReferralCode(): string {
  return useSyncExternalStore(subscribe, snapshot, snapshot).code;
}

export function useReferralCredits(): readonly ReferralCredit[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot).credits;
}

export function useReferralsHydrated(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot).hydrated;
}
