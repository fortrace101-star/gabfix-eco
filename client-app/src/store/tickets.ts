import { useSyncExternalStore } from 'react';

import { readAccountCache, registerAccountCacheReset, writeAccountCache } from '@/lib/account-cache';
import { ApiError } from '@/lib/api/client';
import { uploadTicketScreenshots } from '@/lib/ticket-media';
import {
  createTicketOnServer,
  fetchTicket as fetchTicketFromServer,
  fetchTickets as fetchTicketsFromServer,
  replyToTicket as replyOnServer,
  resolveTicketOnServer,
  type ApiTicket,
  type ApiTicketMessage,
} from '@/lib/api/tickets';

/**
 * P22a/P22b support tickets. Tickets are created against `POST /support/tickets` (J1) so
 * the desk can reply; the device cache (`gabfix.tickets.v1`) still holds the ticket and
 * its local screenshot copies, and a ticket sent while offline stays here until the
 * next refresh. Screenshots are uploaded to the private `support-attachments` bucket
 * before the ticket is created, so the desk sees them too.
 */
const STORAGE_KEY = 'gabfix.tickets.v1';

export const TICKET_SUBJECT_MIN = 4;
export const TICKET_SUBJECT_MAX = 80;
export const TICKET_MESSAGE_MIN = 10;
export const TICKET_MESSAGE_MAX = 1_000;
export const TICKET_MAX_SCREENSHOTS = 3;

export type TicketCategory = 'general' | 'booking' | 'payments' | 'account' | 'cleaner' | 'app';
export type TicketStatus = 'open' | 'in_progress' | 'resolved';

export type TicketScreenshot = { id: string; uri: string; bytes: number };

export type Ticket = {
  /** The `GBT-` reference the API issues (local fallback for an offline ticket). */
  id: string;
  category: TicketCategory;
  subject: string;
  message: string;
  bookingId?: string;
  /** Files copied into the document directory, never base64 in the store. */
  screenshots: TicketScreenshot[];
  status: TicketStatus;
  createdAtISO: string;
  updatedAtISO: string;
  thread: { from: 'customer' | 'support'; text: string; atISO: string }[];
  /** False/absent when the ticket never reached `POST /support/tickets`. */
  synced?: boolean;
};

export type TicketInput = {
  category: TicketCategory;
  subject: string;
  message: string;
  bookingId?: string;
  screenshots?: TicketScreenshot[];
};

export type TicketErrors = Partial<Record<'subject' | 'message', string>>;

/** Pure validation shared by the form and the store (S1 16.3). */
export function validateTicket(input: TicketInput): TicketErrors {
  const errors: TicketErrors = {};
  const subject = input.subject.trim();
  const message = input.message.trim();
  if (subject.length < TICKET_SUBJECT_MIN) {
    errors.subject = `Subject must be at least ${TICKET_SUBJECT_MIN} characters.`;
  } else if (subject.length > TICKET_SUBJECT_MAX) {
    errors.subject = `Subject must be ${TICKET_SUBJECT_MAX} characters or fewer.`;
  }
  if (message.length < TICKET_MESSAGE_MIN) {
    errors.message = `Message must be at least ${TICKET_MESSAGE_MIN} characters.`;
  } else if (message.length > TICKET_MESSAGE_MAX) {
    errors.message = `Message must be ${TICKET_MESSAGE_MAX.toLocaleString('en-US')} characters or fewer.`;
  }
  return errors;
}

const nextTicketId = (existing: readonly Ticket[]): string => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `GBT-${String(Math.floor(10000 + Math.random() * 90000))}`;
    if (!existing.some((ticket) => ticket.id === id)) return id;
  }
  return `GBT-${String(Date.now()).slice(-5)}`;
};

/** Maps the API's ticket + messages onto the shape the screens already render. */
const fromServer = (
  ticket: ApiTicket,
  messages: ApiTicketMessage[],
  screenshots: TicketScreenshot[] = [],
): Ticket => {
  const thread = messages.length
    ? messages.map((message) => ({
        from: message.sender_id === ticket.customerId ? ('customer' as const) : ('support' as const),
        text: message.body,
        atISO: message.created_at,
      }))
    : ticket.lastMessage
      ? [
          {
            from: ticket.lastMessage.fromDesk ? ('support' as const) : ('customer' as const),
            text: ticket.lastMessage.body,
            atISO: ticket.lastMessage.at,
          },
        ]
      : [];

  return {
    id: ticket.reference,
    category: ticket.category,
    subject: ticket.subject,
    message: thread.find((entry) => entry.from === 'customer')?.text ?? ticket.subject,
    bookingId: ticket.bookingReference ?? ticket.bookingId ?? undefined,
    screenshots,
    status: ticket.status,
    createdAtISO: ticket.createdAt,
    updatedAtISO: ticket.lastMessageAt,
    thread,
    synced: true,
  };
};

/** A rejection the customer must see; network and auth failures fall back to the device. */
const isRejection = (error: unknown): error is ApiError =>
  error instanceof ApiError && !error.isNetworkError && !error.isUnauthorized;

type TicketsState = { tickets: Ticket[]; hydrated: boolean };

let state: TicketsState = { tickets: [], hydrated: false };
const listeners = new Set<() => void>();

const getState = () => state;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const emit = () => listeners.forEach((listener) => listener());

const persist = (tickets: Ticket[]) => {
  void writeAccountCache(STORAGE_KEY, tickets);
};

const setTickets = (tickets: Ticket[]) => {
  state = { ...state, tickets };
  emit();
  persist(tickets);
};

/** Called once at boot and when the active account changes. */
export async function hydrateTickets(): Promise<void> {
  let tickets: Ticket[] = [];
  try {
    const parsed = await readAccountCache<unknown>(STORAGE_KEY);
    if (Array.isArray(parsed)) {
      tickets = parsed.filter((item): item is Ticket =>
        Boolean(item && typeof item === 'object' && (item as Ticket).id),
      );
    }
  } catch {
    tickets = [];
  }
  state = { tickets, hydrated: true };
  emit();
  // The server is authoritative once it answers; offline keeps the cached list.
  void refreshTickets();
}

const resetTickets = () => {
  state = { tickets: [], hydrated: false };
  emit();
};

registerAccountCacheReset(resetTickets);

/** Pulls the account's tickets, preserving device screenshots and unsent tickets. */
export async function refreshTickets(): Promise<void> {
  try {
    const remote = await fetchTicketsFromServer();
    if (!remote) return;
    const localById = new Map(state.tickets.map((ticket) => [ticket.id, ticket]));
    const merged = remote.map((ticket) =>
      fromServer(ticket, [], localById.get(ticket.reference)?.screenshots ?? []),
    );
    const remoteIds = new Set(remote.map((ticket) => ticket.reference));
    const unsent = state.tickets.filter((ticket) => !ticket.synced && !remoteIds.has(ticket.id));
    setTickets([...merged, ...unsent]);
  } catch {
    // Offline or signed out: keep the cached list.
  }
}

/** Refreshes one ticket's thread (and status) from the server. */
export async function refreshTicket(id: string | undefined): Promise<void> {
  if (!id) return;
  try {
    const thread = await fetchTicketFromServer(id);
    if (!thread) return;
    const existing = state.tickets.find((ticket) => ticket.id === id);
    const ticket = fromServer(thread.ticket, thread.messages, existing?.screenshots ?? []);
    setTickets([ticket, ...state.tickets.filter((row) => row.id !== id)]);
  } catch {
    // Offline: the cached thread is still readable.
  }
}

/** Sends the ticket to the API, falling back to a device-only ticket when offline. */
export async function submitTicket(input: TicketInput): Promise<Ticket> {
  try {
    // A failed attachment upload must never block the ticket itself.
    let attachmentPaths: string[] = [];
    if (input.screenshots?.length) {
      try {
        attachmentPaths = await uploadTicketScreenshots(input.screenshots);
      } catch {
        attachmentPaths = [];
      }
    }

    const created = await createTicketOnServer({
      category: input.category,
      subject: input.subject.trim(),
      message: input.message.trim(),
      ...(input.bookingId ? { bookingId: input.bookingId } : {}),
      ...(attachmentPaths.length ? { attachmentPaths } : {}),
    });
    if (created) {
      const ticket = fromServer(created.ticket, created.messages, input.screenshots ?? []);
      setTickets([ticket, ...state.tickets]);
      return ticket;
    }
  } catch (error) {
    // A rejected ticket (bad booking reference, validation) must reach the form.
    if (isRejection(error)) throw error;
  }
  return createTicket(input);
}

export function createTicket(input: TicketInput): Ticket {
  const now = new Date().toISOString();
  const ticket: Ticket = {
    id: nextTicketId(state.tickets),
    category: input.category,
    subject: input.subject.trim(),
    message: input.message.trim(),
    bookingId: input.bookingId,
    screenshots: input.screenshots ?? [],
    status: 'open',
    createdAtISO: now,
    updatedAtISO: now,
    thread: [{ from: 'customer', text: input.message.trim(), atISO: now }],
  };
  setTickets([ticket, ...state.tickets]);
  return ticket;
}

/** Appends a customer reply to the ticket thread, on the server when it is reachable. */
export async function sendTicketReply(id: string, body: string): Promise<void> {
  const text = body.trim();
  if (!text) return;
  const ticket = state.tickets.find((row) => row.id === id);
  if (!ticket) return;

  let atISO = new Date().toISOString();
  try {
    const message = await replyOnServer(id, text);
    if (message) atISO = message.created_at;
  } catch (error) {
    if (isRejection(error)) throw error;
    // Offline: keep the reply on the device so nothing is lost mid-compose.
  }

  setTickets(
    state.tickets.map((row) =>
      row.id === id
        ? {
            ...row,
            status: 'open' as const,
            updatedAtISO: atISO,
            thread: [...row.thread, { from: 'customer' as const, text, atISO }],
          }
        : row,
    ),
  );
}

/** Marks the ticket resolved locally and on the server (repeat-safe). */
export async function markTicketResolved(id: string): Promise<void> {
  const now = new Date().toISOString();
  setTickets(
    state.tickets.map((ticket) =>
      ticket.id === id
        ? { ...ticket, status: 'resolved' as const, updatedAtISO: now }
        : ticket,
    ),
  );
  try {
    await resolveTicketOnServer(id);
  } catch {
    // The local status stands; the desk can still resolve it from their side.
  }
}

export function useTickets(): Ticket[] {
  return useSyncExternalStore(subscribe, getState, getState).tickets;
}

export function useTicketsHydrated(): boolean {
  return useSyncExternalStore(subscribe, getState, getState).hydrated;
}

const EMPTY: Ticket[] = [];

export function useTicket(id: string | undefined): Ticket | undefined {
  const tickets = useSyncExternalStore(subscribe, getState, getState).tickets;
  if (!id) return undefined;
  return (tickets.length ? tickets : EMPTY).find((ticket) => ticket.id === id);
}
