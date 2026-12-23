import { supabase } from './supabase';

/**
 * Live updates. The API runs as an edge function and cannot push to the browser, but
 * every operational table is in the `supabase_realtime` publication (migration
 * 20261125202000), so the console listens to Postgres changes and reloads the page it
 * is on. Debounced because one desk action often touches several tables at once.
 *
 * Support tables keep their own channel so a customer message only refreshes the
 * Support page and the sidebar badge, not bookings, payments and customers
 * (support.md §5.4).
 */
const TABLES = [
  'bookings',
  'booking_items',
  'job_assignments',
  'quotes',
  'inspections',
  'inspection_addenda',
  'payments',
  'cash_handovers',
  'cash_disputes',
  'job_costs',
  'cancellation_requests',
  'booking_feedback',
  'reviews',
] as const;

const SUPPORT_TABLES = [
  'support_conversations',
  'support_messages',
  'support_tickets',
  'support_ticket_messages',
] as const;

export type LiveStatus = 'connecting' | 'live' | 'offline';

// Supabase reuses an existing channel with the same topic, so a remount that happens
// before the old channel finished leaving (React 19 runs effects twice in dev) would
// silently join the dead one: status `SUBSCRIBED`, no events ever. Unique topics keep
// every subscription its own socket binding.
let topicSeq = 0;

function subscribeTables(
  prefix: string,
  tables: readonly string[],
  onChange: () => void,
  onStatus?: (status: LiveStatus) => void,
  debounceMs = 1200,
): () => void {
  let timer: number | null = null;
  const ping = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      onChange();
    }, debounceMs);
  };

  // Resume reconciliation: one reload when the tab becomes visible again or
  // the connection returns, so a dropped socket never leaves stale rows up.
  const onVisible = () => {
    if (document.visibilityState === 'visible') ping();
  };
  const onOnline = () => ping();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);

  onStatus?.('connecting');
  topicSeq += 1;
  const channel = supabase.channel(`${prefix}-${topicSeq}`);
  for (const table of tables) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, ping);
  }
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') onStatus?.('live');
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      onStatus?.('offline');
    }
  });

  return () => {
    if (timer !== null) window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
    void supabase.removeChannel(channel);
  };
}

export function subscribeToOperations(
  onChange: () => void,
  onStatus?: (status: LiveStatus) => void,
): () => void {
  return subscribeTables('console-operations', TABLES, onChange, onStatus);
}

/** Support-only channel: new tickets, ticket replies and chats. */
export function subscribeToSupport(onChange: () => void): () => void {
  return subscribeTables('console-support', SUPPORT_TABLES, onChange, undefined, 600);
}
