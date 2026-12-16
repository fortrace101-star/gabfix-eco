import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft, LifeBuoy, MessageCircle, RefreshCw } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { OfflineBanner } from '@/components/offline-banner';
import { Screen } from '@/components/ui/screen';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';
import { colors, font, radius, space, text } from '@/theme';
import { RequireRole } from '@/components/require-role';

type TicketRow = SupportRow;
type ChatRow = SupportRow;

type SupportMessage = {
  id: string;
  sender_id: string;
  created_at: string;
  body: string;
};

type SupportRow = {
  id: string;
  reference: string;
  category: string | null;
  subject: string | null;
  status: string;
  last_message_at: string;
  customer: { full_name: string } | null;
  booking: { reference: string } | null;
  messages: SupportMessage[];
};

/**
 * The desk sees one queue per entry point: support tickets and the single
 * chat thread per customer. A row appears only while its last message is not
 * the signed-in user's, i.e. someone is waiting for a reply.
 */
async function fetchDeskRows(): Promise<{ tickets: TicketRow[]; chats: ChatRow[] }> {
  const [tickets, chats] = await Promise.all([
    supabase
      .from('support_tickets' as never)
      .select(
        'id, reference, category, subject, status, last_message_at, customer:profiles!support_tickets_customer_id_fkey(full_name), booking:bookings!support_tickets_booking_id_fkey(reference)',
      )
      .order('last_message_at', { ascending: true })
      .limit(100),
    supabase
      .from('support_conversations' as never)
      .select(
        'id, reference, category, subject, status, last_message_at, customer:profiles!support_conversations_customer_id_fkey(full_name)',
      )
      .order('last_message_at', { ascending: true })
      .limit(100),
  ]);

  const firstError = tickets.error ?? chats.error;
  if (firstError) throw new Error(firstError.message);

  const [ticketMessages, chatMessages] = await Promise.all([
    supabase
      .from('support_ticket_messages' as never)
      .select('id, ticket_id, sender_id, created_at, body')
      .order('created_at', { ascending: true }),
    supabase
      .from('support_messages' as never)
      .select('id, conversation_id, sender_id, created_at, body')
      .order('created_at', { ascending: true }),
  ]);
  if (ticketMessages.error) throw new Error(ticketMessages.error.message);
  if (chatMessages.error) throw new Error(chatMessages.error.message);

  const byTicket = new Map<string, SupportMessage[]>();
  for (const message of (ticketMessages.data ?? []) as unknown as (SupportMessage & {
    ticket_id: string;
  })[]) {
    const list = byTicket.get(message.ticket_id) ?? [];
    list.push(message);
    byTicket.set(message.ticket_id, list);
  }
  const byConversation = new Map<string, SupportMessage[]>();
  for (const message of (chatMessages.data ?? []) as unknown as (SupportMessage & {
    conversation_id: string;
  })[]) {
    const list = byConversation.get(message.conversation_id) ?? [];
    list.push(message);
    byConversation.set(message.conversation_id, list);
  }

  const viewerId = (await supabase.auth.getUser()).data.user?.id;

  const sorted = (rows: unknown[], messagesById: (row: { id: string }) => SupportMessage[]) =>
    rows
      .map((row) => {
        const r = row as SupportRow;
        const messages = messagesById(r).sort((a, b) => a.created_at.localeCompare(b.created_at));
        return { ...r, messages };
      })
      .sort((a, b) => a.last_message_at.localeCompare(b.last_message_at));

  const waiting = (row: SupportRow) => {
    const last = row.messages[row.messages.length - 1];
    return Boolean(last && last.sender_id !== viewerId);
  };

  return {
    tickets: sorted((tickets.data ?? []) as TicketRow[], (row) => byTicket.get(row.id) ?? []).filter(
      waiting,
    ),
    chats: sorted((chats.data ?? []) as ChatRow[], (row) => byConversation.get(row.id) ?? []).filter(
      waiting,
    ),
  };
}

const statusLabel = (status: string) => status.replaceAll('_', ' ');

function SupportContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const [tab, setTab] = useState<'tickets' | 'chats'>('tickets');
  const [refreshing, setRefreshing] = useState(false);

  const query = useQuery({
    queryKey: ['support', 'desk'],
    queryFn: fetchDeskRows,
    staleTime: 30_000,
  });

  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: ['support', 'desk'] });
    }, [queryClient]),
  );

  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      await query.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [query]);

  const rows = query.data?.[tab] ?? [];

  return (
    <Screen
      title="Support"
      subtitle="Tickets and chats waiting for a reply"
      action={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh the support queue"
          onPress={() => void reload()}
          hitSlop={8}
        >
          <RefreshCw size={20} color={colors.green700} strokeWidth={2} />
        </Pressable>
      }
    >
      <View style={styles.segments}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'tickets' }}
          onPress={() => setTab('tickets')}
          style={[styles.segment, tab === 'tickets' && styles.segmentOn]}
        >
          <Text style={[styles.segmentText, tab === 'tickets' && styles.segmentTextOn]}>
            Tickets · {query.data?.tickets.length ?? 0}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'chats' }}
          onPress={() => setTab('chats')}
          style={[styles.segment, tab === 'chats' && styles.segmentOn]}
        >
          <Text style={[styles.segmentText, tab === 'chats' && styles.segmentTextOn]}>
            Chats · {query.data?.chats.length ?? 0}
          </Text>
        </Pressable>
      </View>
      <OfflineBanner />

      {query.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.green500} />
        </View>
      ) : query.error ? (
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>Could not load the support queue</Text>
          <Text style={styles.emptyBody}>{query.error.message}</Text>
          <Pressable accessibilityRole="button" onPress={() => void reload()} style={styles.retry}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : rows.length === 0 ? (
        <View style={styles.center}>
          <LifeBuoy size={30} color={colors.textMuted} strokeWidth={1.8} />
          <Text style={styles.emptyTitle}>All caught up</Text>
          <Text style={styles.emptyBody}>
            {tab === 'tickets'
              ? 'No ticket is waiting for a reply from this account.'
              : 'No chat is waiting for a reply from this account.'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) =>
            tab === 'tickets' ? (
              <TicketRowView
                ticket={item}
                onPress={() => router.push(`/support/tickets/${item.id}` as never)}
              />
            ) : (
              <ChatRowView chat={item} onPress={() => router.push('/chat' as never)} />
            )
          }
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void reload()}
              tintColor={colors.green500}
            />
          }
        />
      )}
    </Screen>
  );
}

function TicketRowView({ ticket, onPress }: { ticket: TicketRow; onPress: () => void }) {
  const last = ticket.messages[ticket.messages.length - 1];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Ticket ${ticket.reference}, ${ticket.subject ?? ''}, ${statusLabel(ticket.status)}. Open ticket`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.icon}>
        <LifeBuoy size={20} color={colors.green700} strokeWidth={2} />
      </View>
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <Text style={styles.name} numberOfLines={1}>
            {ticket.reference} · {ticket.subject ?? 'Support'}
          </Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.caption} numberOfLines={1}>
            {ticket.customer?.full_name ?? 'Customer'} · {statusLabel(ticket.status)}
          </Text>
        </View>
        <Text style={styles.caption} numberOfLines={2}>
          {last?.body ?? 'No message yet.'}
        </Text>
      </View>
      <ArrowLeft size={16} color={colors.textMuted} style={styles.arrow} />
    </Pressable>
  );
}

function ChatRowView({ chat, onPress }: { chat: ChatRow; onPress: () => void }) {
  const last = chat.messages[chat.messages.length - 1];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Chat with ${chat.customer?.full_name ?? 'customer'}. Open chat`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.icon}>
        <MessageCircle size={20} color={colors.green700} strokeWidth={2} />
      </View>
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <Text style={styles.name} numberOfLines={1}>
            {chat.customer?.full_name ?? 'Customer'}
            {chat.booking?.reference ? ` · ${chat.booking.reference}` : ''}
          </Text>
        </View>
        <Text style={styles.caption} numberOfLines={2}>
          {last?.body ?? 'No message yet.'}
        </Text>
      </View>
      <ArrowLeft size={16} color={colors.textMuted} style={styles.arrow} />
    </Pressable>
  );
}

export default function SupportScreen() {
  return (
    <RequireRole roles={['customer_relations', 'manager', 'admin']}>
      <SupportContent />
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  segments: {
    flexDirection: 'row',
    gap: space[2],
    marginBottom: space[3],
  },
  segment: {
    flex: 1,
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    borderRadius: radius.button,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentOn: {
    backgroundColor: colors.green50,
  },
  segmentText: {
    ...text.bodyM,
    color: colors.textMuted,
  },
  segmentTextOn: {
    color: colors.green700,
    fontFamily: font.bodySemi,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    paddingHorizontal: space[6],
  },
  emptyTitle: { ...text.h3, textAlign: 'center' },
  emptyBody: { ...text.body, color: colors.textMuted, textAlign: 'center' },
  retry: {
    marginTop: space[2],
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    borderRadius: radius.button,
    backgroundColor: colors.green50,
  },
  retryText: { ...text.button, color: colors.green700 },
  list: { paddingBottom: space[8] },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[4],
  },
  rowPressed: { opacity: 0.75 },
  icon: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: { flex: 1, gap: 3 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  name: { ...text.bodyM, fontFamily: font.bodySemi, flex: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  caption: { ...text.caption, color: colors.textMuted },
  arrow: { transform: [{ rotate: '180deg' }] },
});
