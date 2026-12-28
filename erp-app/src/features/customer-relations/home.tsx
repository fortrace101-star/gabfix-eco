import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Text } from 'react-native';

import {
  EmptyText,
  ErrorCard,
  HomeCard,
  LoadingCard,
  Row,
  SectionHead,
  Stat,
  StatDivider,
  StatRow,
  homeStyles,
  type SectionProps,
} from '@/features/home/kit';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';

type OldestItem = {
  kind: 'ticket' | 'chat';
  id: string;
  title: string;
  preview: string;
  when: string;
};

async function fetchRelationsQueue() {
  const [tickets, conversations, oldestTicket, oldestChat] = await Promise.all([
    supabase
      .from('support_tickets' as never)
      .select('id', { count: 'exact', head: true })
      .in('status', ['open', 'in_progress']),
    supabase
      .from('support_conversations')
      .select('id, last_message_at, last_read_by_staff_at'),
    supabase
      .from('support_tickets' as never)
      .select('id, reference, subject, last_message_at, customer:profiles!support_tickets_customer_id_fkey(full_name)')
      .in('status', ['open', 'in_progress'])
      .order('last_message_at', { ascending: true })
      .limit(1),
    supabase
      .from('support_conversations' as never)
      .select('id, last_message_at, customer:profiles!support_conversations_customer_id_fkey(full_name), booking:bookings!support_conversations_booking_id_fkey(reference)')
      .order('last_message_at', { ascending: true })
      .limit(1),
  ]);
  const firstError = tickets.error ?? conversations.error ?? oldestTicket.error ?? oldestChat.error;
  if (firstError) throw new Error((firstError as { message: string }).message);
  const waitingChats = (conversations.data ?? []).filter(
    (row: { last_message_at: string | null; last_read_by_staff_at: string | null }) =>
      row.last_message_at &&
      (!row.last_read_by_staff_at ||
        new Date(row.last_message_at).getTime() > new Date(row.last_read_by_staff_at).getTime()),
  ).length;

  const ticketRow = (oldestTicket.data ?? [])[0] as
    | { id: string; reference: string; subject: string | null; last_message_at: string; customer: { full_name: string } | null }
    | undefined;
  const chatRow = (oldestChat.data ?? [])[0] as
    | { id: string; last_message_at: string; customer: { full_name: string } | null; booking: { reference: string } | null }
    | undefined;

  let oldest: OldestItem | null = null;
  if (ticketRow && (!chatRow || ticketRow.last_message_at <= chatRow.last_message_at)) {
    oldest = {
      kind: 'ticket',
      id: ticketRow.id,
      title: `${ticketRow.reference} · ${ticketRow.subject ?? 'Support'}`,
      preview: ticketRow.customer?.full_name ?? 'Customer',
      when: ticketRow.last_message_at,
    };
  } else if (chatRow) {
    oldest = {
      kind: 'chat',
      id: chatRow.id,
      title: chatRow.customer?.full_name ?? 'Customer',
      preview: chatRow.booking?.reference ? `Chat · ${chatRow.booking.reference}` : 'Chat',
      when: chatRow.last_message_at,
    };
  }

  return {
    tickets: (tickets.count ?? 0) as number,
    chats: waitingChats,
    oldest,
  };
}

function useRelationsQueue() {
  const { profile } = useAuth();
  return useQuery({
    queryKey: ['home', 'relations-queue', profile?.id],
    queryFn: fetchRelationsQueue,
    enabled: !!profile,
  });
}

export function QueueSection({ section }: SectionProps) {
  const router = useRouter();
  const { data, error, refetch } = useRelationsQueue();
  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;
  const total = data.tickets + data.chats;
  return (
    <>
      <SectionHead title={section.title} />
      {total ? (
        <>
          <StatRow>
            <Stat label="Open tickets" value={data.tickets} />
            <StatDivider />
            <Stat label="Chats waiting" value={data.chats} />
          </StatRow>
          {data.oldest ? (
            <HomeCard>
              <Row
                title={data.oldest.title}
                subtitle={`${data.oldest.preview} · waiting since ${new Date(data.oldest.when).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
                onPress={() =>
                  data.oldest?.kind === 'ticket'
                    ? router.push(`/support/tickets/${data.oldest.id}` as never)
                    : router.push('/support' as never)
                }
                right={<Text style={homeStyles.link}>Reply</Text>}
              />
            </HomeCard>
          ) : null}
          <HomeCard>
            <Row
              title="Open inbox"
              subtitle="Tickets and customer chats in one queue"
              onPress={() => router.push('/support' as never)}
            />
          </HomeCard>
        </>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

export function FollowUpsSection({ section }: SectionProps) {
  return (
    <>
      <SectionHead title={section.title} />
      <EmptyText>{section.emptyText}</EmptyText>
    </>
  );
}

export function CustomersSection() {
  const router = useRouter();
  return (
    <HomeCard>
      <Text style={homeStyles.cardTitle}>Customer search</Text>
      <Text style={homeStyles.caption}>
        Find a customer&apos;s booking and chat from the Support screen.
      </Text>
      <Row title="Open Support" onPress={() => router.push('/support' as never)} />
    </HomeCard>
  );
}