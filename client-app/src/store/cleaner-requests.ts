import { useSyncExternalStore } from 'react';

import { readAccountCache, registerAccountCacheReset, writeAccountCache } from '@/lib/account-cache';

/**
 * P17 “Request a different cleaner”. The customer asks for another cleaner and the
 * desk decides. A request covers every visit of the plan, not one visit. The plan keeps
 * its current cleaner until the desk answers.
 */
const STORAGE_KEY = 'gabfix.cleaner-requests.v1';

export type CleanerRequestStatus = 'pending' | 'approved' | 'declined';

export type CleanerRequest = {
  bookingId: string;
  status: CleanerRequestStatus;
  requestedAtISO: string;
  /** Roster id of the cleaner the customer prefers; absent means “any available cleaner”. */
  cleanerId?: string;
  cleanerName?: string;
  /** The desk's answer, once it decides. */
  decidedAtISO?: string;
  /** Cleaner the desk put on the plan. */
  assignedCleanerName?: string;
  /** Every request covers every visit of the plan. */
  scope: 'all_visits';
};

type CleanerRequestsState = {
  requests: Record<string, CleanerRequest>;
  hydrated: boolean;
};

let state: CleanerRequestsState = { requests: {}, hydrated: false };
const listeners = new Set<() => void>();

const getState = () => state;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const persist = (requests: Record<string, CleanerRequest>) => {
  void writeAccountCache(STORAGE_KEY, requests);
};

const setRequests = (requests: Record<string, CleanerRequest>) => {
  state = { ...state, requests };
  listeners.forEach((listener) => listener());
  persist(requests);
};

/** Called once at boot and when the active account changes. */
export async function hydrateCleanerRequests(): Promise<void> {
  let requests: Record<string, CleanerRequest> = {};
  try {
    const parsed = await readAccountCache<unknown>(STORAGE_KEY);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      requests = parsed as Record<string, CleanerRequest>;
    }
  } catch {
    requests = {};
  }
  state = { requests, hydrated: true };
  listeners.forEach((listener) => listener());
}

const resetCleanerRequests = () => {
  state = { requests: {}, hydrated: false };
  listeners.forEach((listener) => listener());
};

registerAccountCacheReset(resetCleanerRequests);

export function getCleanerRequest(bookingId: string): CleanerRequest | undefined {
  return state.requests[bookingId];
}

/** A pending request replaces an older one: a plan has one open request at a time. */
export function requestCleanerChange(
  bookingId: string,
  cleaner?: { id: string; name: string },
): CleanerRequest {
  const request: CleanerRequest = {
    bookingId,
    status: 'pending',
    requestedAtISO: new Date().toISOString(),
    cleanerId: cleaner?.id,
    cleanerName: cleaner?.name,
    scope: 'all_visits',
  };
  setRequests({ ...state.requests, [bookingId]: request });
  return request;
}

export function withdrawCleanerRequest(bookingId: string): void {
  if (!state.requests[bookingId]) return;
  const next = { ...state.requests };
  delete next[bookingId];
  setRequests(next);
}

export function useCleanerRequests(): Record<string, CleanerRequest> {
  return useSyncExternalStore(subscribe, getState, getState).requests;
}

export function useCleanerRequestsHydrated(): boolean {
  return useSyncExternalStore(subscribe, getState, getState).hydrated;
}
