import { supabase } from './supabase';
import { senderSummary, type QueueItem } from './support-queue';

export type SupportStatus = 'open' | 'waiting_on_customer' | 'resolved';
export type SupportCategory = 'booking' | 'payment' | 'service' | 'account' | 'other';

export type SupportConversation = QueueItem & {
  status: SupportStatus;
  unread: boolean;
};

export type SupportMessage = {
  id: string;
  body: string;
  createdAt: string;
  mine: boolean;
  senderName: string;
};

export async function loadSupportQueue(): Promise<SupportConversation[]> {
  const [conversationsRes, profilesRes, messagesRes] = await Promise.all([
    supabase
      .from('support_conversations')
      .select(
        'id, reference, customer_id, subject, category, status, last_message_at, last_read_by_staff_at',
      )
      .order('last_message_at', { ascending: false }),
    supabase.from('profiles').select('id, full_name, phone'),
    supabase
      .from('support_messages')
      .select('conversation_id, sender_id, body, created_at')
      .order('created_at', { ascending: false }),
  ]);

  const failure = conversationsRes.error ?? profilesRes.error ?? messagesRes.error;
  if (failure) throw new Error(failure.message);

  const profileById = new Map((profilesRes.data ?? []).map((row) => [row.id, row]));
  const byConversation = new Map<
    string,
    { conversation_id: string; sender_id: string; body: string; created_at: string }[]
  >();
  // A4: a thread reaches the desk once it has any message, whoever sent it. An empty
  // row (opening the chat or signing up can create one) stays hidden until then, and
  // a desk-started chat is visible before the customer replies.
  for (const message of messagesRes.data ?? []) {
    const list = byConversation.get(message.conversation_id) ?? [];
    list.push(message);
    byConversation.set(message.conversation_id, list);
  }

  return (conversationsRes.data ?? [])
    .filter((row) => byConversation.has(row.id))
    .map((row) => {
      const profile = profileById.get(row.customer_id);
      const messages = byConversation.get(row.id) ?? [];
      const lastMessage = messages[0];
      const summary = senderSummary(messages, row.customer_id);
      const lastRead = row.last_read_by_staff_at ? new Date(row.last_read_by_staff_at).getTime() : 0;
      const lastMessageAt = new Date(row.last_message_at).getTime();
      const status = row.status as SupportStatus;
      const needsReply = status !== 'resolved' && summary.lastSender === 'customer';
      return {
        kind: 'chat' as const,
        id: row.id,
        reference: row.reference,
        customerId: row.customer_id,
        customerName: profile?.full_name ?? 'Customer',
        phone: profile?.phone ?? '',
        subject: row.subject,
        category: row.category as SupportCategory,
        status,
        bookingReference: null,
        lastMessageAt: row.last_message_at,
        lastMessage: lastMessage?.body ?? '',
        lastSender: summary.lastSender,
        lastReadByStaffAt: row.last_read_by_staff_at,
        isNew: !row.last_read_by_staff_at,
        needsReply,
        waitingSince: needsReply ? summary.waitingSince : null,
        unread: lastMessageAt > lastRead,
      };
    });
}

export type CustomerChat = { id: string; status: SupportStatus; hasMessages: boolean } | null;

/** The single support row for a customer, if it exists, without loading its messages. */
export async function loadCustomerChat(customerId: string): Promise<CustomerChat> {
  const { data, error } = await supabase
    .from('support_conversations')
    .select('id, status, support_messages(count)')
    .eq('customer_id', customerId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const counts = data.support_messages as unknown as { count: number }[] | null;
  return {
    id: data.id,
    status: data.status as SupportStatus,
    hasMessages: (counts?.[0]?.count ?? 0) > 0,
  };
}

export const isActiveChat = (chat: CustomerChat): chat is { id: string; status: SupportStatus; hasMessages: boolean } =>
  Boolean(chat && chat.hasMessages && chat.status !== 'resolved');

export type StartSupportChatResult = {
  conversationId: string;
  reference: string;
  created: boolean;
  /** False when an active thread already existed; open it instead of sending again. */
  sent: boolean;
};

/** Start or reuse the single support thread for a customer (F10, guide §10.2). */
export async function startSupportChat(
  customerId: string,
  message: string,
  category: SupportCategory = 'other',
  subject?: string,
): Promise<StartSupportChatResult> {
  const { data, error } = await supabase.rpc('start_support_chat', {
    p_customer: customerId,
    p_message: message,
    p_category: category,
    p_subject: subject ?? undefined,
  });
  if (error) throw new Error(error.message);
  const row = data?.[0];
  if (!row) throw new Error('The chat could not be started.');
  return {
    conversationId: row.conversation_id,
    reference: row.reference,
    created: row.created,
    sent: row.sent,
  };
}

export async function loadSupportMessages(conversationId: string): Promise<SupportMessage[]> {
  const messagesRes = await supabase
    .from('support_messages')
    .select('id, sender_id, body, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });
  if (messagesRes.error) throw new Error(messagesRes.error.message);

  const rows = messagesRes.data ?? [];
  const senderIds = Array.from(new Set(rows.map((row) => row.sender_id)));
  const [{ data: auth }, profilesRes] = await Promise.all([
    supabase.auth.getUser(),
    senderIds.length > 0
      ? supabase.from('profiles').select('id, auth_user_id, full_name').in('id', senderIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (profilesRes.error) throw new Error(profilesRes.error.message);

  const myAuthId = auth.user?.id ?? null;
  const profiles = (profilesRes.data ?? []) as { id: string; auth_user_id: string | null; full_name: string }[];
  const myProfileId = profiles.find((row) => row.auth_user_id === myAuthId)?.id ?? null;
  const nameById = new Map(profiles.map((row) => [row.id, row.full_name]));

  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    mine: row.sender_id === myProfileId,
    senderName: nameById.get(row.sender_id) ?? 'Gabfix',
  }));
}

export async function sendSupportReply(conversationId: string, body: string): Promise<void> {
  const text = body.trim();
  if (!text) throw new Error('Write a reply first.');

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error('Your session expired. Sign in again.');

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id')
    .eq('auth_user_id', auth.user.id)
    .maybeSingle();
  if (profileError || !profile) throw new Error(profileError?.message ?? 'No staff profile found.');

  const { error } = await supabase.from('support_messages').insert({
    conversation_id: conversationId,
    sender_id: profile.id,
    body: text,
  });
  if (error) throw new Error(error.message);

  await supabase
    .from('support_conversations')
    .update({ last_read_by_staff_at: new Date().toISOString(), status: 'waiting_on_customer' })
    .eq('id', conversationId);
}

export async function updateSupportStatus(
  conversationId: string,
  status: SupportStatus,
): Promise<void> {
  const { error } = await supabase
    .from('support_conversations')
    .update({
      status,
      last_read_by_staff_at: new Date().toISOString(),
    })
    .eq('id', conversationId);
  if (error) throw new Error(error.message);
}

export async function markSupportRead(conversationId: string): Promise<void> {
  const { error } = await supabase
    .from('support_conversations')
    .update({ last_read_by_staff_at: new Date().toISOString() })
    .eq('id', conversationId);
  if (error) throw new Error(error.message);
}

/** Park a thread without answering: drop the desk read marker. */
export async function markSupportUnread(conversationId: string): Promise<void> {
  const { error } = await supabase
    .from('support_conversations')
    .update({ last_read_by_staff_at: null })
    .eq('id', conversationId);
  if (error) throw new Error(error.message);
}
