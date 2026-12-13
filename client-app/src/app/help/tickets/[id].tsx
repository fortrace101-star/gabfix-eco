import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { CheckCircle2, LifeBuoy } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { relativeTime } from '@/components/help/ticket-row';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { KeyboardScreen } from '@/components/ui/keyboard-screen';
import { StatusChip, type StatusChipTone } from '@/components/ui/status-chip';
import { TopBar } from '@/components/ui/top-bar';
import { ticketCategoryLabel } from '@/config/help';
import { dateLong, time12 } from '@/utils/format';
import {
  markTicketResolved,
  refreshTicket,
  sendTicketReply,
  useTicket,
  type TicketStatus,
} from '@/store/tickets';
import { base, colors, font, radius, space, text } from '@/theme';

const statusMeta: Record<TicketStatus, { label: string; tone: StatusChipTone }> = {
  open: { label: 'Open', tone: 'warning' },
  in_progress: { label: 'In progress', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'success' },
};

/** P22b one ticket: header, original message, screenshots, thread (S1 16.3). */
export default function TicketDetailScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;
  const ticket = useTicket(id);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);

  // The desk's replies live on the server; the cached ticket renders immediately.
  useEffect(() => {
    void refreshTicket(id);
  }, [id]);

  // Pull in desk replies while the ticket is open (and again when it regains focus).
  useFocusEffect(
    useCallback(() => {
      void refreshTicket(id);
    }, [id]),
  );
  useEffect(() => {
    if (!id) return;
    const timer = setInterval(() => {
      void refreshTicket(id);
    }, 10_000);
    return () => clearInterval(timer);
  }, [id]);

  const sendReply = async () => {
    const text = reply.trim();
    if (!text || sending || !ticket) return;
    setSending(true);
    setReplyError(null);
    try {
      await sendTicketReply(ticket.id, text);
      setReply('');
    } catch (error) {
      setReplyError(
        error instanceof Error && error.message
          ? error.message
          : 'Your reply could not be sent. Please try again.',
      );
    } finally {
      setSending(false);
    }
  };

  if (!ticket) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <TopBar title="Ticket" />
        <EmptyState
          icon={LifeBuoy}
          title="Ticket not found"
          body="We could not find this ticket. It may have been removed from your account."
          actionLabel="Back to Help centre"
          onAction={() => router.replace('/help' as Href)}
        />
      </SafeAreaView>
    );
  }

  const status = statusMeta[ticket.status];
  const created = new Date(ticket.createdAtISO);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <TopBar title={ticket.id} />
      <KeyboardScreen contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <Text style={styles.code} maxFontSizeMultiplier={1.2}>
              {ticket.id}
            </Text>
            <StatusChip label={status.label} tone={status.tone} />
          </View>
          <Text style={styles.subject} maxFontSizeMultiplier={1.3}>
            {ticket.subject}
          </Text>
          <Text style={styles.meta} maxFontSizeMultiplier={1.2}>
            {ticketCategoryLabel(ticket.category)}
            {ticket.bookingId ? ` · ${ticket.bookingId}` : ''}
          </Text>
          <Text style={styles.meta} maxFontSizeMultiplier={1.2}>
            Sent {dateLong(created)} at {time12(created)}
          </Text>
        </View>

        <View style={[base.card, styles.thread]}>
          {ticket.thread.map((entry, index) => (
            <View key={`${entry.atISO}-${index}`} style={styles.message}>
              <View style={styles.messageHeader}>
                <Text style={styles.author} maxFontSizeMultiplier={1.2}>
                  {entry.from === 'support' ? 'Gabfix support' : 'You'}
                </Text>
                <Text style={styles.meta} maxFontSizeMultiplier={1.2}>
                  {relativeTime(entry.atISO)}
                </Text>
              </View>
              <Text style={styles.bodyText} maxFontSizeMultiplier={1.3}>
                {entry.text}
              </Text>
            </View>
          ))}
        </View>

        {ticket.screenshots.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={1.2}>
              Screenshots
            </Text>
            <View style={styles.thumbs}>
              {ticket.screenshots.map((shot) => (
                <Image key={shot.id} source={{ uri: shot.uri }} style={styles.thumb} />
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.replyCard}>
          <Input
            label="Reply"
            value={reply}
            onChangeText={setReply}
            placeholder="Add more detail or answer the team"
            multiline
            numberOfLines={3}
            maxLength={1_000}
            inputStyle={styles.replyInput}
            error={replyError ?? undefined}
          />
          <Button
            label="Send reply"
            onPress={sendReply}
            loading={sending}
            disabled={!reply.trim()}
          />
        </View>

        {ticket.status !== 'resolved' ? (
          <Button
            label="Mark as resolved"
            variant="secondary"
            icon={CheckCircle2}
            onPress={() => void markTicketResolved(ticket.id)}
          />
        ) : null}

        <Text style={styles.note} maxFontSizeMultiplier={1.3}>
          The Gabfix team replies here and by email to the address on your account. A reply you send
          after resolving reopens the ticket.
        </Text>
      </KeyboardScreen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space[4], paddingBottom: space[10], gap: space[4] },
  header: { gap: space[2] },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
  },
  code: { ...text.caption, fontFamily: font.bodySemi, color: colors.green700 },
  subject: { ...text.h2 },
  meta: { ...text.caption },
  thread: { gap: space[4] },
  message: { gap: space[1] },
  messageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
  },
  author: { ...text.caption, fontFamily: font.bodySemi, color: colors.text },
  bodyText: { ...text.body, lineHeight: 21 },
  section: { gap: space[2] },
  sectionTitle: { ...text.caption, fontFamily: font.bodySemi, color: colors.textMuted },
  replyCard: { ...base.card, gap: space[3] },
  replyInput: { minHeight: 80, paddingTop: space[3], textAlignVertical: 'top' },
  thumbs: { flexDirection: 'row', gap: space[2] },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: radius.button,
    backgroundColor: colors.disabledBg,
  },
  note: { ...text.caption, lineHeight: 18 },
});
