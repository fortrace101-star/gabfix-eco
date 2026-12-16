import { ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, font, radius, shadow, space, text } from '@/theme';

export type SectionProps = {
  /** The section entry from HOME_SECTIONS (title, emptyText). */
  section: { title: string; emptyText: string };
};

export function SectionHead({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={homeStyles.sectionHead}>
      <Text style={homeStyles.sectionTitle}>{title}</Text>
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}>
          <Text style={homeStyles.link}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function HomeCard({ children }: { children: ReactNode }) {
  return <View style={homeStyles.card}>{children}</View>;
}

export function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <View style={homeStyles.stat}>
      <Text style={homeStyles.statValue}>{value}</Text>
      <Text style={homeStyles.statLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <View style={homeStyles.statCard}>{children}</View>;
}

export function StatDivider() {
  return <View style={homeStyles.statDivider} />;
}

export function Row({
  title,
  subtitle,
  onPress,
  right,
}: {
  title: string;
  subtitle?: string;
  onPress?: () => void;
  right?: ReactNode;
}) {
  const body = (
    <>
      <View style={homeStyles.rowBody}>
        <Text style={homeStyles.rowTitle} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={homeStyles.caption} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? (onPress ? <ChevronRight size={18} color={colors.textMuted} /> : null)}
    </>
  );
  if (!onPress) return <View style={homeStyles.row}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={homeStyles.row}>
      {body}
    </Pressable>
  );
}

export function EmptyText({ children }: { children: ReactNode }) {
  return <Text style={homeStyles.emptyCaption}>{children}</Text>;
}

export function LoadingCard() {
  return (
    <View style={[homeStyles.card, homeStyles.center]}>
      <ActivityIndicator color={colors.green500} />
    </View>
  );
}

export function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onRetry} style={homeStyles.card}>
      <Text style={homeStyles.cardTitle}>Could not load this section</Text>
      <Text style={homeStyles.caption}>{message}</Text>
      <Text style={homeStyles.link}>Tap to try again</Text>
    </Pressable>
  );
}

export const homeStyles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', paddingVertical: space[6] },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[2],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  cardTitle: { ...text.h3 },
  caption: { ...text.caption },
  emptyCaption: { ...text.caption, paddingHorizontal: space[1] },
  link: { ...text.bodyM, color: colors.green500 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { ...text.h2 },
  statCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: space[3],
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { ...text.h1, lineHeight: 32 },
  statLabel: { ...text.caption, textAlign: 'center' },
  statDivider: { width: 1, height: 32, backgroundColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[2] },
  rowBody: { flex: 1, gap: 2 },
  rowTitle: { ...text.bodyM },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    backgroundColor: colors.green50,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipLabel: { ...text.caption, color: colors.green900, fontFamily: font.bodySemi },
  chipCount: { ...text.caption, color: colors.green900 },
});
