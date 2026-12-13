import { supabase } from './supabase';

export type TicketStatus = 'open' | 'in_progress' | 'resolved';
export type TicketCategory = 'booking' | 'payment' | 'service' | 'account' | 'other';

export type SupportTicket = {
  id: string;
  reference: string;
  customerId: string;
  customerName: string;
  phone: string;
  category: TicketCategory;
  subject: string;
  bookingReference: string | null;
  status: TicketStatus;
  lastMessageAt: string;
  lastMessage: string;
  messageCount: number;
};

export type TicketMessage = {
  id: string;
  body: string;
  createdAt: string;
  mine: boolean;
  senderName: string;
  attachments: { path: string; url: string }[];
};

const TICKET_ATTACHMENT_BUCKET = 'support-attachments';

/** Desk-side tickets read straight from Supabase (RLS lets the desk see and work every ticket). A desk reply moves the ticket to `in_progress` via the database trigger. */
export async function loadTickets(): Promise<SupportTicket[]> {
  const [ticketsRes, profilesRes, messagesRes] = await Promise.all([
    supabase
      .from('support_tickets')
      .select('id, reference, customer_id, category, subject, booking_id, status, last_message_at, bookings(reference)')
      .order('last_message_at', { ascending: false }),
    supabase.from('profiles').select('id, full_name, phone'),
    supabase
      .from('support_ticket_messages')
      .select('ticket_id, body, created_at')
      .order('created_at', { ascending: false }),
  ]);

  const failure = ticketsRes.error ?? profilesRes.error ?? messagesRes.error;
  if (failure) throw new Error(failure.message);

  const profileById = new Map((profilesRes.data ?? []).map((row) => [row.id, row]));
  const lastByTicket = new Map<string, string>();
  const countByTicket = new Map<string, number>();
  for (const message of messagesRes.data ?? []) {
    countByTicket.set(message.ticket_id, (countByTicket.get(message.ticket_id) ?? 0) + 1);
    if (!lastByTicket.has(message.ticket_id)) lastByTicket.set(message.ticket_id, message.body);
  }

  return (ticketsRes.data ?? []).map((row) => {
    const profile = profileById.get(row.customer_id);
    const booking = row.bookings as { reference: string } | null;
    return {
      id: row.id,
      reference: row.reference,
      customerId: row.customer_id,
      customerName: profile?.full_name ?? 'Customer',
      phone: profile?.phone ?? '',
      category: row.category as TicketCategory,
      subject: row.subject,
      bookingReference: booking?.reference ?? null,
      status: row.status as TicketStatus,
      lastMessageAt: row.last_message_at,
      lastMessage: lastByTicket.get(row.id) ?? '',
      messageCount: countByTicket.get(row.id) ?? 0,
    };
  });
}

export async function loadTicketMessages(ticketId: string): Promise<TicketMessage[]> {
  const [{ data: auth }, messagesRes, profilesRes] = await Promise.all([
    supabase.auth.getUser(),
    supabase
      .from('support_ticket_messages')
      .select('id, sender_id, body, created_at, attachment_paths')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true }),
    supabase.from('profiles').select('id, auth_user_id, full_name'),
  ]);

  if (messagesRes.error) throw new Error(messagesRes.error.message);
  if (profilesRes.error) throw new Error(profilesRes.error.message);

  const myAuthId = auth.user?.id ?? null;
  const myProfileId =
    (profilesRes.data ?? []).find((row) => row.auth_user_id === myAuthId)?.id ?? null;
  const nameById = new Map((profilesRes.data ?? []).map((row) => [row.id, row.full_name]));

  const rows = messagesRes.data ?? [];
  const paths = rows.flatMap((row) => row.attachment_paths ?? []);
  const urlByPath = new Map<string, string>();
  if (paths.length > 0) {
    const { data: links } = await supabase.storage
      .from(TICKET_ATTACHMENT_BUCKET)
      .createSignedUrls(paths, 60 * 60);
    for (const link of links ?? []) {
      if (link.signedUrl && link.path) urlByPath.set(link.path, link.signedUrl);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    mine: row.sender_id === myProfileId,
    senderName: nameById.get(row.sender_id) ?? 'Gabfix',
    attachments: (row.attachment_paths ?? [])
      .map((path) => ({ path, url: urlByPath.get(path) ?? '' }))
      .filter((entry) => Boolean(entry.url)),
  }));
}

async function deskProfileId(): Promise<string> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error('Your session expired. Sign in again.');

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id')
    .eq('auth_user_id', auth.user.id)
    .maybeSingle();
  if (profileError || !profile) throw new Error(profileError?.message ?? 'No staff profile found.');
  return profile.id;
}

/** Reply on a ticket. The database trigger moves it to `in_progress` and stamps activity. */
export async function replyToTicket(ticketId: string, body: string): Promise<void> {
  const text = body.trim();
  if (!text) throw new Error('Write a reply first.');

  const senderId = await deskProfileId();
  const { error } = await supabase.from('support_ticket_messages').insert({
    ticket_id: ticketId,
    sender_id: senderId,
    body: text,
    attachment_paths: [],
  });
  if (error) throw new Error(error.message);
}

export async function setTicketStatus(ticketId: string, status: TicketStatus): Promise<void> {
  const { error } = await supabase
    .from('support_tickets')
    .update({ status })
    .eq('id', ticketId);
  if (error) throw new Error(error.message);
}
