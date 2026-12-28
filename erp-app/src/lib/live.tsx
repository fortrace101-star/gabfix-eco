import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';

/**
 * LiveProvider (Notifs & State §6, Phase 3) — one Realtime channel per signed-in
 * role. Table changes debounce into React Query invalidations so the screens
 * that read those tables refresh without polling. Polling stays only as the
 * offline fallback (see `useTabBadges`).
 */

export type LiveStatus = 'connecting' | 'live' | 'offline';

type TableBinding = {
  table: string;
  /** Postgres-changes filter, e.g. `technician_id=eq.<uuid>`. */
  filter?: string;
  /** Query-key prefixes to invalidate when the table changes. */
  keys: string[];
};

type LiveContextValue = { status: LiveStatus };

const LiveContext = createContext<LiveContextValue>({ status: 'offline' });

const JOB_KEYS = ['jobs', 'job', 'home', 'company', 'schedule', 'dispatch', 'badges'];
const CASH_KEYS = ['cash', 'job', 'home', 'company', 'badges'];
const INSPECTION_KEYS = ['inspections', 'inspection', 'home', 'company', 'job'];
const BOOKING_KEYS = ['jobs', 'job', 'home', 'company', 'schedule', 'dispatch', 'badges'];

function bindingsFor(role: string | null, userId: string | null): TableBinding[] {
  if (!userId) return [];
  switch (role) {
    case 'technician':
      return [
        {
          table: 'job_assignments',
          filter: `technician_id=eq.${userId}`,
          keys: BOOKING_KEYS,
        },
        { table: 'bookings', keys: BOOKING_KEYS },
        { table: 'inspections', keys: INSPECTION_KEYS },
        { table: 'payments', keys: CASH_KEYS },
        { table: 'cash_handovers', keys: CASH_KEYS },
        { table: 'booking_messages', keys: ['badges'] },
      ];
    case 'manager':
      return [
        { table: 'bookings', keys: BOOKING_KEYS },
        { table: 'job_assignments', keys: BOOKING_KEYS },
        { table: 'quotes', keys: ['job', 'jobs', 'home', 'company'] },
        { table: 'inspections', keys: INSPECTION_KEYS },
        { table: 'payments', keys: CASH_KEYS },
        { table: 'cash_handovers', keys: CASH_KEYS },
        { table: 'cash_disputes', keys: ['cash', 'home', 'company', 'job'] },
        { table: 'job_costs', keys: ['job', 'home', 'company'] },
        { table: 'booking_messages', keys: ['badges'] },
      ];
    case 'admin':
      return [
        { table: 'bookings', keys: BOOKING_KEYS },
        { table: 'job_assignments', keys: JOB_KEYS },
        { table: 'quotes', keys: ['job', 'jobs', 'home', 'company'] },
        { table: 'inspections', keys: INSPECTION_KEYS },
        { table: 'payments', keys: CASH_KEYS },
        { table: 'cash_handovers', keys: CASH_KEYS },
        { table: 'cash_disputes', keys: ['cash', 'home', 'company', 'job'] },
        { table: 'job_costs', keys: ['job', 'home', 'company'] },
        { table: 'booking_messages', keys: ['badges'] },
      ];
    case 'customer_relations':
      return [
        { table: 'bookings', keys: BOOKING_KEYS },
        { table: 'support_conversations', keys: ['support', 'home'] },
        { table: 'support_messages', keys: ['support', 'home'] },
        { table: 'booking_messages', keys: ['badges'] },
      ];
    case 'sales_operator':
      return [
        { table: 'bookings', keys: BOOKING_KEYS },
        { table: 'quotes', keys: ['job', 'jobs', 'home', 'company'] },
        { table: 'sales_leads', keys: ['leads', 'home'] },
        { table: 'sales_proposals', keys: ['leads', 'approvals', 'home'] },
        { table: 'sales_follow_ups', keys: ['follow-ups', 'home'] },
        { table: 'commission_entries', keys: ['commission', 'home'] },
      ];
    case 'laundry_operator':
      return [
        { table: 'bookings', keys: BOOKING_KEYS },
        { table: 'laundry_orders', keys: ['laundry', 'home'] },
        { table: 'laundry_order_events', keys: ['laundry', 'home'] },
      ];
    default:
      return [
        { table: 'bookings', keys: BOOKING_KEYS },
        { table: 'job_assignments', keys: JOB_KEYS },
      ];
  }
}

const DEBOUNCE_MS = 400;

export function LiveProvider({ children }: { children: ReactNode }) {
  const { profile, role } = useAuth();
  const queryClient = useQueryClient();
  const profileId = profile?.id ?? null;
  const [online, setOnline] = useState(true);
  const [status, setStatus] = useState<LiveStatus>('offline');
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const bindings = useMemo(() => bindingsFor(role, profileId), [role, profileId]);
  const allKeys = useMemo(() => {
    const seen = new Set<string>();
    for (const binding of bindings) for (const key of binding.keys) seen.add(key);
    return Array.from(seen);
  }, [bindings]);

  // Network reachability gates the channel; the offline banner stays the loud
  // signal and coming back online rebuilds the subscription.
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false);
    });
    void NetInfo.fetch()
      .then((state) => setOnline(state.isConnected !== false))
      .catch(() => undefined);
    return unsubscribe;
  }, []);

  // Debounced invalidation: a burst of changes on one table refreshes its
  // screens once.
  const invalidate = useMemo(() => {
    const schedule = (key: string, delay: number) => {
      if (timers.current.has(key)) return;
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          void queryClient.invalidateQueries({ queryKey: [key] });
        }, delay),
      );
    };
    return {
      keys: (keys: string[]) => {
        for (const key of keys) schedule(key, DEBOUNCE_MS);
      },
      all: () => {
        for (const key of allKeys) schedule(key, 0);
      },
    };
  }, [allKeys, queryClient]);

  // Clear pending timers on unmount / account change.
  useEffect(
    () => () => {
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
    },
    [],
  );

  // One channel per role. `notifications` keeps its own channel in
  // NotificationsProvider; this one covers the operational tables.
  useEffect(() => {
    if (!profileId || bindings.length === 0 || !online) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStatus('offline');
      return;
    }

    setStatus('connecting');
    let channel = supabase.channel(
      `live:${role ?? 'user'}:${profileId}:${Math.random().toString(36).slice(2)}`,
    );
    for (const binding of bindings) {
      channel = channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: binding.table,
          ...(binding.filter ? { filter: binding.filter } : {}),
        },
        () => invalidate.keys(binding.keys),
      );
    }

    channel.subscribe((nextStatus) => {
      if (nextStatus === 'SUBSCRIBED') {
        setStatus('live');
        // Reconcile anything missed while connecting or offline.
        invalidate.all();
      } else if (nextStatus === 'CHANNEL_ERROR' || nextStatus === 'TIMED_OUT' || nextStatus === 'CLOSED') {
        setStatus('offline');
      }
    });

    return () => {
      void supabase.removeChannel(channel);
    };
    // `invalidate` is stable for the current keys; rebuilding on every render
    // would churn the channel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, role, online, bindings]);

  // Resume reconciliation: coming back to the foreground refreshes every live
  // screen once so a dropped socket never leaves stale data up.
  useEffect(() => {
    if (!profileId) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') invalidate.all();
    });
    return () => subscription.remove();
  }, [profileId, invalidate]);

  const value = useMemo<LiveContextValue>(() => ({ status }), [status]);

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

/** Current realtime status for the header dot and the polling fallback. */
export function useLiveStatus(): LiveStatus {
  return useContext(LiveContext).status;
}
