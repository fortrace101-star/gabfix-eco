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
import { formatDay, formatMoney, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/auth';

const STAGES = ['lead', 'contacted', 'proposal', 'won', 'lost'] as const;
const STAGE_LABELS: Record<string, string> = {
  lead: 'Lead',
  contacted: 'Contacted',
  proposal: 'Proposal',
  won: 'Won',
  lost: 'Lost',
};

type LeadCount = { stage: string };

function useSalesProfile() {
  const { profile } = useAuth();
  return profile?.id;
}

export function PipelineSection({ section }: SectionProps) {
  const router = useRouter();
  const profileId = useSalesProfile();
  const { data, error, refetch } = useQuery({
    queryKey: ['home', 'sales-pipeline', profileId],
    enabled: !!profileId,
    queryFn: async () => {
      const { data: rows, error: queryError } = await supabase
        .from('sales_leads' as never)
        .select('stage')
        .eq('owner_id', profileId!);
      if (queryError) throw new Error(queryError.message);
      return (rows ?? []) as unknown as LeadCount[];
    },
  });

  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;

  const count = (stage: string) => data.filter((row) => row.stage === stage).length;
  if (!data.length) {
    return (
      <>
        <SectionHead title={section.title} actionLabel="New lead" onAction={() => router.push('/leads')} />
        <EmptyText>{section.emptyText}</EmptyText>
      </>
    );
  }
  return (
    <>
      <SectionHead title={section.title} actionLabel="All leads" onAction={() => router.push('/leads')} />
      <StatRow>
        {STAGES.map((stage, index) => (
          <Stat key={stage} label={STAGE_LABELS[stage]} value={count(stage)} />
        ))}
      </StatRow>
      <HomeCard>
        <Text style={homeStyles.caption}>Counts include every stage on your pipeline.</Text>
      </HomeCard>
    </>
  );
}

export function SalesFollowUpsSection({ section }: SectionProps) {
  const router = useRouter();
  const profileId = useSalesProfile();
  const { data, error, refetch } = useQuery({
    queryKey: ['home', 'sales-follow-ups', profileId],
    enabled: !!profileId,
    queryFn: async () => {
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      const { data: rows, error: queryError } = await supabase
        .from('sales_follow_ups' as never)
        .select('id, due_at, note, sales_leads(name)')
        .eq('owner_id', profileId!)
        .is('done_at', null)
        .lte('due_at', end.toISOString())
        .order('due_at', { ascending: true })
        .limit(5);
      if (queryError) throw new Error(queryError.message);
      return (rows ?? []) as unknown as {
        id: string;
        due_at: string;
        note: string | null;
        sales_leads: { name: string } | null;
      }[];
    },
  });

  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;
  return (
    <>
      <SectionHead title={section.title} actionLabel="All" onAction={() => router.push('/follow-ups')} />
      {data.length ? (
        <HomeCard>
          {data.map((row) => (
            <Row
              key={row.id}
              title={row.sales_leads?.name ?? 'Lead'}
              subtitle={`${formatDay(row.due_at)} · ${formatTime(row.due_at)}${row.note ? ` · ${row.note}` : ''}`}
              onPress={() => router.push('/follow-ups')}
            />
          ))}
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

export function SalesCommissionSection({ section }: SectionProps) {
  const router = useRouter();
  const profileId = useSalesProfile();
  const { data, error, refetch } = useQuery({
    queryKey: ['home', 'sales-commission', profileId],
    enabled: !!profileId,
    queryFn: async () => {
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const { data: rows, error: queryError } = await supabase
        .from('commission_entries' as never)
        .select('amount, status')
        .eq('owner_id', profileId!)
        .gte('computed_at', monthStart);
      if (queryError) throw new Error(queryError.message);
      return (rows ?? []) as unknown as { amount: number; status: string }[];
    },
  });

  if (error) return <ErrorCard message={error.message} onRetry={() => void refetch()} />;
  if (!data) return <LoadingCard />;
  const total = data.reduce((sum, row) => sum + Number(row.amount), 0);
  return (
    <>
      <SectionHead title={section.title} actionLabel="Details" onAction={() => router.push('/commission')} />
      {data.length ? (
        <HomeCard>
          <Text style={homeStyles.cardTitle}>{formatMoney(total)}</Text>
          <Text style={homeStyles.caption}>
            {data.length} entr{data.length === 1 ? 'y' : 'ies'} this month. Open Commission for the
            status of each one.
          </Text>
        </HomeCard>
      ) : (
        <EmptyText>{section.emptyText}</EmptyText>
      )}
    </>
  );
}

/** Customer role fallback inside the staff app. */
export function SupportSection({ section }: SectionProps) {
  const router = useRouter();
  return (
    <>
      <SectionHead title={section.title} />
      <HomeCard>
        <Row title="Open Support" onPress={() => router.push('/support' as never)} />
      </HomeCard>
    </>
  );
}

export function CustomerTodaySection({ section }: SectionProps) {
  return (
    <>
      <SectionHead title={section.title} />
      <EmptyText>{section.emptyText}</EmptyText>
    </>
  );
}
