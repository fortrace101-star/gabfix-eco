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

async function fetchRelationsQueue() {
  const [tickets, conversations] = await Promise.all([
    supabase
      .from('support_tickets' as never)
      .select('id', { count: 'exact', head: true })
      .in('status', ['open', 'in_progress']),
    supabase
      .from('support_conversations')
      .select('id, last_message_at, last_read_by_staff_at'),
  ]);
  const firstError = tickets.error ?? conversations.error;
  if (firstError) throw new Error((firstError as { message: string }).message);
  const waitingChats = (conversations.data ?? []).filter(
    (row: { last_message_at: string | null; last_read_by_staff_at: string | null }) =>
      row.last_message_at &&
      (!row.last_read_by_staff_at ||
        new Date(row.last_message_at).getTime() > new Date(row.last_read_by_staff_at).getTime()),
  ).length;
  return {
    tickets: (tickets.count ?? 0) as number,
    chats: waitingChats,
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
          <HomeCard>
            <Row
              title="Open Support"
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
