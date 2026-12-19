import type { PageId } from '../types';

import { supabase } from './supabase';

export type NavBadges = Partial<Record<PageId, number>>;

/**
 * Counts of work waiting in each sidebar queue. They are the same numbers the
 * pages lead with, read with one round trip so the nav stays current without
 * opening a page: bookings to confirm, cancellation requests, uninvoiced quote
 * requests, support items needing a reply and costs awaiting a decision.
 */
export async function loadNavBadges(): Promise<NavBadges> {
  const [
    pendingBookings,
    cancellations,
    quotes,
    costs,
    conversations,
    chatMessages,
    tickets,
    ticketMessages,
  ] = await Promise.all([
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
      .select('id, customer_id, status, last_message_at'),
    supabase.from('support_messages').select('conversation_id, sender_id, created_at'),
    supabase.from('support_tickets').select('id, customer_id, status'),
    supabase.from('support_ticket_messages').select('ticket_id, sender_id, created_at'),
  ]);

  const failure =
    pendingBookings.error ??
    cancellations.error ??
    quotes.error ??
    costs.error ??
    conversations.error ??
    chatMessages.error ??
    tickets.error ??
    ticketMessages.error;
  if (failure) throw new Error(failure.message);

  const lastMessageBy = (
    rows: { sender_id: string; created_at: string }[],
  ): { sender_id: string; created_at: string } | null => {
    let latest: { sender_id: string; created_at: string } | null = null;
    for (const row of rows) {
      if (!latest || row.created_at > latest.created_at) latest = row;
    }
    return latest;
  };

  // Needs reply = not resolved and the last message came from the customer
  // (support.md §5.3). A thread with no messages is not waiting yet.
  const chatMessagesBy = new Map<string, { sender_id: string; created_at: string }[]>();
  for (const message of chatMessages.data ?? []) {
    const list = chatMessagesBy.get(message.conversation_id) ?? [];
    list.push(message);
    chatMessagesBy.set(message.conversation_id, list);
  }
  const chatsNeedingReply = (conversations.data ?? []).filter((row) => {
    if (row.status === 'resolved') return false;
    const last = lastMessageBy(chatMessagesBy.get(row.id) ?? []);
    return Boolean(last && last.sender_id === row.customer_id);
  }).length;

  const ticketMessagesBy = new Map<string, { sender_id: string; created_at: string }[]>();
  for (const message of ticketMessages.data ?? []) {
    const list = ticketMessagesBy.get(message.ticket_id) ?? [];
    list.push(message);
    ticketMessagesBy.set(message.ticket_id, list);
  }
  const ticketsNeedingReply = (tickets.data ?? []).filter((row) => {
    if (row.status === 'resolved') return false;
    const last = lastMessageBy(ticketMessagesBy.get(row.id) ?? []);
    return Boolean(last && last.sender_id === row.customer_id);
  }).length;

  return {
    approvals: (pendingBookings.count ?? 0) + (cancellations.count ?? 0),
    quotes: quotes.count ?? 0,
    costs: costs.count ?? 0,
    support: chatsNeedingReply + ticketsNeedingReply,
  };
}
