import { useRouter } from 'expo-router';
import { Text } from 'react-native';

import {
  EmptyText,
  HomeCard,
  Row,
  SectionHead,
  homeStyles,
  type SectionProps,
} from '@/features/home/kit';

/** Sales operator Home sections. The sales schema arrives in Phase 6. */
export function PipelineSection({ section }: SectionProps) {
  return (
    <>
      <SectionHead title={section.title} />
      <HomeCard>
        <Text style={homeStyles.cardTitle}>Sales workspace</Text>
        <Text style={homeStyles.caption}>
          Leads, proposals and follow-ups need the sales tables. That part is next.
        </Text>
      </HomeCard>
    </>
  );
}

export function SalesFollowUpsSection({ section }: SectionProps) {
  return (
    <>
      <SectionHead title={section.title} />
      <EmptyText>{section.emptyText}</EmptyText>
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
