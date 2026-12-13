import type { PageId } from '../types';

import { supabase } from './supabase';

export type NavBadges = Partial<Record<PageId, number>>;

/**
 * Counts of work waiting in each sidebar queue. They are the same numbers the
 * pages lead with, read with one round trip so the nav stays current without
 * opening a page: bookings to confirm, cancellation requests, uninvoiced quote
 * requests, unread support threads and costs awaiting a decision.
 */
export async function loadNavBadges(): Promise<NavBadges> {
  const [pendingBookings, cancellations, quotes, costs, support, supportMessages, tickets] = await Promise.all([
    supabase
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .in('source', ['staff', 'sales'])
      .in('status', ['requested', 'awaiting_confirmation']),
    supabase
      .from('cancellation_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    supabase.from('quotes').select('id', { count: 'exact', head: true }).eq('status', 'requested'),
    supabase.from('job_costs').select('id', { count: 'exact', head: true }).eq('status', 'submitted'),
    supabase
      .from('support_conversations')
      .select('id, customer_id, last_message_at, last_read_by_staff_at'),
    supabase.from('support_messages').select('conversation_id, sender_id'),
    supabase
      .from('support_tickets')
      .select('id', { count: 'exact', head: true })
      .in('status', ['open', 'in_progress']),
  ]);

  const failure =
    pendingBookings.error ??
    cancellations.error ??
    quotes.error ??
    costs.error ??
    support.error ??
    supportMessages.error ??
    tickets.error;
  if (failure) throw new Error(failure.message);

  const customerByConversation = new Map(
    (support.data ?? []).map((row) => [row.id, row.customer_id]),
  );
  // A conversation with no customer message is not a waiting thread yet.
  const answered = new Set<string>();
  for (const message of supportMessages.data ?? []) {
    if (customerByConversation.get(message.conversation_id) === message.sender_id) {
      answered.add(message.conversation_id);
    }
  }

  const supportUnread = (support.data ?? []).filter(
    (row) =>
      answered.has(row.id) &&
      (!row.last_read_by_staff_at ||
        new Date(row.last_message_at).getTime() > new Date(row.last_read_by_staff_at).getTime()),
  ).length;

  return {
    approvals: (pendingBookings.count ?? 0) + (cancellations.count ?? 0),
    quotes: quotes.count ?? 0,
    costs: costs.count ?? 0,
    support: supportUnread + (tickets.count ?? 0),
  };
}
