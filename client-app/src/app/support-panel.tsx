import { router } from 'expo-router';
import { Button } from '@/components/ui/button';
import { TopBar } from '@/components/ui/top-bar';
import { colors, space, radius, text, font } from '@/theme';
import { MessageCircle, CheckCircle2, MessageSquare, Shield, HelpCircle } from 'lucide-react-native';
import { StyleSheet, Text, View, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const radiusCustom = {
  half: 999,
  message: 16,
};


/** Support panel showing customer messages and support team responses with distinct styling */
export default function SupportPanelScreen() {
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <TopBar title="Support" />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {/* Header section */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Get help</Text>
          <Text style={styles.headerSubtitle}>
            Chat with our support team or browse the FAQs
          </Text>
        </View>

        {/* Quick action cards */}
        <View style={styles.actionCards}>
          <Pressable style={styles.actionCard} onPress={() => router.push('/help/faq')}>
            <View style={styles.actionIcon}>
              <HelpCircle size={24} color={colors.green700} strokeWidth={1.5} />
            </View>
            <View style={styles.actionText}>
              <Text style={styles.actionLabel}>FAQs</Text>
              <Text style={styles.actionCaption}>Common questions and answers</Text>
            </View>
            <CheckCircle2 size={18} color={colors.textMuted} strokeWidth={2} />
          </Pressable>

          <Pressable style={styles.actionCard} onPress={() => router.push('/help/contact')}>
            <View style={styles.actionIcon}>
              <MessageCircle size={24} color={colors.green700} strokeWidth={1.5} />
            </View>
            <View style={styles.actionText}>
              <Text style={styles.actionLabel}>Contact support</Text>
              <Text style={styles.actionCaption}>Call, WhatsApp or email us</Text>
            </View>
            <MessageSquare size={18} color={colors.textMuted} strokeWidth={2} />
          </Pressable>
        </View>

        {/* Support conversation placeholder */}
        <View style={styles.conversationSection}>
          <View style={styles.sectionHeader}>
            <Shield size={18} color={colors.green700} strokeWidth={2} />
            <Text style={styles.sectionTitle}>Support conversation</Text>
          </View>

          <View style={styles.conversationEmpty}>
            <View style={styles.emptyIcon}>
              <MessageSquare size={32} color={colors.textMuted} strokeWidth={1.5} />
            </View>
            <Text style={styles.emptyTitle}>No conversation yet</Text>
            <Text style={styles.emptyText}>
              Start a chat with our support team and your messages will appear here
            </Text>
            <Button
              label="Start a conversation"
              variant="primary"
              onPress={() => router.push('/help/contact')}
              style={styles.startButton}
            />
          </View>

          {/* Example of how support team messages would appear */}
          <View style={styles.exampleSection}>
            <Text style={styles.exampleLabel}>Example conversation</Text>

            {/* Customer message bubble */}
            <View style={styles.customerBubble}>
              <View style={styles.bubbleContent}>
                <Text style={styles.customerText}>
                  Hi, I need help with my booking GBX-1234567890
                </Text>
              </View>
              <View style={[styles.bubbleTail, styles.customerTail]} />
            </View>
            <Text style={styles.bubbleTime}>10:30 AM</Text>

            {/* Support team message bubble - distinct appearance */}
            <View style={styles.supportBubble}>
              <View style={styles.supportHeader}>
                <View style={styles.supportAvatar}>
                  <Shield size={12} color={colors.whiteOverlay} strokeWidth={2} />
                </View>
                <View style={styles.supportMeta}>
                  <Text style={styles.supportName}>Gabfix Support</Text>
                  <Text style={styles.supportTime}>10:32 AM</Text>
                </View>
              </View>
              <View style={[styles.bubbleContent, styles.supportBubbleContent]}>
                <Text style={styles.supportText}>
                  Hello! I&apos;d be happy to help you with your booking. Let me look that up for you.
                </Text>
              </View>
              <View style={[styles.bubbleTail, styles.supportTail]} />
            </View>

            {/* Another customer message */}
            <View style={styles.customerBubble}>
              <View style={styles.bubbleContent}>
                <Text style={styles.customerText}>
                  It&apos;s for a carpet cleaning service scheduled for tomorrow
                </Text>
              </View>
              <View style={[styles.bubbleTail, styles.customerTail]} />
            </View>
            <Text style={styles.bubbleTime}>10:33 AM</Text>

            {/* Support team response */}
            <View style={styles.supportBubble}>
              <View style={styles.supportHeader}>
                <View style={styles.supportAvatar}>
                  <Shield size={12} color={colors.whiteOverlay} strokeWidth={2} />
                </View>
                <View style={styles.supportMeta}>
                  <Text style={styles.supportName}>Gabfix Support</Text>
                  <Text style={styles.supportTime}>10:35 AM</Text>
                </View>
              </View>
              <View style={[styles.bubbleContent, styles.supportBubbleContent]}>
                <Text style={styles.supportText}>
                  Thanks for the details! I can see your booking. Our technician is confirmed for
                  tomorrow at 10:00 AM. Is there anything specific you&apos;d like to discuss?
                </Text>
              </View>
              <View style={[styles.bubbleTail, styles.supportTail]} />
            </View>
          </View>

          <Text style={styles.exampleNote}>
            This is how conversations will appear once connected to the support service
          </Text>
        </View>

        {/* Footer info */}
        <View style={styles.footer}>
          <View style={styles.footerRow}>
            <MessageCircle size={16} color={colors.textMuted} strokeWidth={1.5} />
            <Text style={styles.footerText}>
              Support team available 7 days a week
            </Text>
          </View>
          <Text style={styles.footerHint}>
            Customer messages appear on the right · Support team responses on the left with the
            Gabfix badge
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  scrollContent: { padding: space[4], paddingBottom: space[10] },
  header: { marginBottom: space[4] },
  headerTitle: { ...text.h1 },
  headerSubtitle: { ...text.body, color: colors.textMuted, marginTop: space[1] },
  actionCards: { gap: space[3] },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[3],
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.tile,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: space[3],
  },
  actionText: { flex: 1, gap: 2 },
  actionLabel: { ...text.bodyM, fontFamily: font.bodySemi, color: colors.text },
  actionCaption: { ...text.caption, color: colors.textMuted },
  conversationSection: { marginTop: space[5] },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    marginBottom: space[3],
  },
  sectionTitle: { ...text.h3 },
  conversationEmpty: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  supportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: space[1],
    marginLeft: space[2],
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: radiusCustom.half,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space[3],
  },
  emptyTitle: { ...text.bodyM, fontFamily: font.bodySemi, marginBottom: space[2] },
  emptyText: { ...text.caption, color: colors.textMuted, textAlign: 'center', marginBottom: space[4] },
  startButton: { minWidth: 200 },
  exampleSection: { marginTop: space[4] },
  exampleLabel: {
    ...text.caption,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: space[3],
  },
  customerBubble: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: space[2],
  },
  supportBubble: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: space[3],
  },
  supportAvatar: {
    width: 24,
    height: 24,
    borderRadius: radiusCustom.half,
    backgroundColor: colors.green500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportMeta: { marginLeft: space[2], gap: 1 },
  supportName: { ...text.caption, fontFamily: font.bodySemi, color: colors.green700 },
  supportTime: { ...text.caption, color: colors.textMuted },
  bubbleContent: {
    maxWidth: '80%',
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radiusCustom.message,
  },
  customerBubbleContent: {
    backgroundColor: colors.green700,
    borderTopRightRadius: 4,
  },
  supportBubbleContent: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  customerTail: {
    backgroundColor: colors.green700,
    right: -2,
    borderBottomRightRadius: 0,
  },
  supportTail: {
    backgroundColor: colors.surface,
    left: -2,
    borderBottomLeftRadius: 0,
    borderWidth: 1,
    borderColor: colors.border,
  },
  customerText: { ...text.body, color: colors.whiteOverlay },
  supportText: { ...text.body, color: colors.text },
  bubbleTail: {
    width: 12,
    height: 12,
    borderRadius: radiusCustom.half,
    position: 'absolute',
    bottom: -6,
  },
  bubbleTime: {
    ...text.caption,
    color: colors.textMuted,
    fontSize: 10,
    marginLeft: space[5],
    marginBottom: space[1],
  },
  exampleNote: {
    ...text.caption,
    color: colors.textMuted,
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: space[3],
  },
  footer: { marginTop: space[5], paddingTop: space[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginBottom: space[2] },
  footerText: { ...text.caption, color: colors.textMuted },
  footerHint: { ...text.caption, color: colors.textMuted, textAlign: 'center' },
});

