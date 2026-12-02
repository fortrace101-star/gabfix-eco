import { apiRequest } from '@/lib/api/client';
import { hasApiBaseUrl } from '@/lib/config';

/**
 * J1 support tickets: `GET/POST /support/tickets` and the reply/resolve routes. The
 * ticket centre keeps working offline (the store falls back to the phone), but a ticket
 * sent to the API is the one the desk can answer.
 */

export type ApiTicketCategory = 'general' | 'booking' | 'payments' | 'account' | 'cleaner' | 'app';
export type ApiTicketStatus = 'open' | 'in_progress' | 'resolved';

export type ApiTicket = {
  id: string;
  reference: string;
  customerId: string;
  category: ApiTicketCategory;
  subject: string;
  bookingId: string | null;
  bookingReference: string | null;
  status: ApiTicketStatus;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string;
  messageCount: number;
  lastMessage: { body: string; at: string; fromDesk: boolean } | null;
};

export type ApiTicketMessage = {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
  /** Signed links for the screenshots sent with the message (private bucket). */
  attachments?: { path: string; url: string }[];
};

export type TicketThread = { ticket: ApiTicket; messages: ApiTicketMessage[] };

/** Every ticket on the account, newest activity first; null when no API is configured. */
export async function fetchTickets(): Promise<ApiTicket[] | null> {
  if (!hasApiBaseUrl) return null;
  const { tickets } = await apiRequest<{ tickets: ApiTicket[] }>('/support/tickets');
  return tickets;
}

/** `GET /support/tickets/{reference}`; null when no API is configured. */
export async function fetchTicket(reference: string): Promise<TicketThread | null> {
  if (!hasApiBaseUrl || !reference) return null;
  return apiRequest<TicketThread>(`/support/tickets/${encodeURIComponent(reference)}`);
}

export type NewTicket = {
  category: ApiTicketCategory;
  subject: string;
  message: string;
  /** The booking reference the customer typed, if any. */
  bookingId?: string;
  /** Paths from `requestTicketAttachmentTargets` after the files land. */
  attachmentPaths?: string[];
};

export type TicketAttachmentTarget = { path: string; uploadUrl: string };

/** `POST /support/tickets/attachments`; null when no API is configured. */
export async function requestTicketAttachmentTargets(
  attachments: { contentType: string; bytes: number }[],
): Promise<TicketAttachmentTarget[] | null> {
  if (!hasApiBaseUrl || attachments.length === 0) return null;
  const { uploads } = await apiRequest<{ uploads: TicketAttachmentTarget[] }>(
    '/support/tickets/attachments',
    { method: 'POST', body: { attachments } },
  );
  return uploads;
}

/** `POST /support/tickets`; null when no API is configured. */
export async function createTicketOnServer(input: NewTicket): Promise<TicketThread | null> {
  if (!hasApiBaseUrl) return null;
  return apiRequest<TicketThread>('/support/tickets', { method: 'POST', body: input });
}

export async function replyToTicket(
  reference: string,
  body: string,
): Promise<ApiTicketMessage | null> {
  if (!hasApiBaseUrl) return null;
  const { message } = await apiRequest<{ message: ApiTicketMessage }>(
    `/support/tickets/${encodeURIComponent(reference)}/messages`,
    { method: 'POST', body: { body } },
  );
  return message;
}

export async function resolveTicketOnServer(reference: string): Promise<ApiTicket | null> {
  if (!hasApiBaseUrl) return null;
  const { ticket } = await apiRequest<{ ticket: ApiTicket }>(
    `/support/tickets/${encodeURIComponent(reference)}/resolve`,
    { method: 'POST' },
  );
  return ticket;
}
