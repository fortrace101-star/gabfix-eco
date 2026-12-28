import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MapPin, RotateCcw } from 'lucide-react-native';

import { colors, radius, space, text } from '@/theme';

export type SharingState = 'sending' | 'waiting' | 'permission' | 'failed' | 'off';

type SharingStatusProps = {
  state: SharingState;
  /** When the last point was sent (ms), for "Last sent 20 seconds ago". */
  lastSentAt?: number | null;
  retrying?: boolean;
  onRetry?: () => void;
  onStop?: () => void;
  onStart?: () => void;
  onOpenSettings?: () => void;
};

function ago(ms: number | null | undefined, now: number): string {
  if (!ms) return 'never';
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'} ago`;
  const minutes = Math.round(seconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
}

/** Location sharing state with a word label and the action that fixes it. */
export function SharingStatus({
  state,
  lastSentAt,
  retrying,
  onRetry,
  onStop,
  onStart,
  onOpenSettings,
}: SharingStatusProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (state !== 'sending') return;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [state]);

  const copy: Record<SharingState, { message: string; tone: 'ok' | 'wait' | 'warn' }> = {
    sending: {
      message: `Customer can see you. Last sent ${ago(lastSentAt, now)}`,
      tone: 'ok',
    },
    waiting: { message: 'Getting your location', tone: 'wait' },
    permission: { message: 'Customer cannot see you', tone: 'warn' },
    failed: { message: 'Your location did not send', tone: 'warn' },
    off: { message: 'Location sharing is off', tone: 'wait' },
  };
  const { message, tone } = copy[state];

  return (
    <View
      style={[styles.card, tone === 'ok' && styles.ok, tone === 'warn' && styles.warn]}
      accessibilityRole="text"
      accessibilityLabel={`Location sharing: ${message}`}>
      <View style={styles.row}>
        <MapPin
          size={16}
          color={tone === 'ok' ? colors.green700 : tone === 'warn' ? colors.error : colors.textMuted}
        />
        <Text style={[styles.message, tone === 'ok' && styles.okText, tone === 'warn' && styles.warnText]}>
          {message}
        </Text>
      </View>

      {state === 'sending' && onStop ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Stop sharing location" onPress={onStop} hitSlop={8}>
          <Text style={styles.stop}>Stop sharing</Text>
        </Pressable>
      ) : null}
      {state === 'permission' && onOpenSettings ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Open settings" onPress={onOpenSettings} hitSlop={8}>
          <Text style={styles.action}>Open settings</Text>
        </Pressable>
      ) : null}
      {state === 'failed' && onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try sending your location again"
          onPress={onRetry}
          disabled={retrying}
          hitSlop={8}
          style={styles.retry}>
          <RotateCcw size={13} color={colors.error} />
          <Text style={styles.action}>{retrying ? 'Sending…' : 'Try again'}</Text>
        </Pressable>
      ) : null}
      {state === 'off' && onStart ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Start sharing location" onPress={onStart} hitSlop={8}>
          <Text style={styles.action}>Start sharing</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    gap: space[2],
  },
  ok: { backgroundColor: colors.successBg, borderColor: colors.green100 },
  warn: { backgroundColor: colors.errorBg, borderColor: colors.errorBg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  message: { ...text.body, flex: 1, color: colors.textMuted },
  okText: { color: colors.green700 },
  warnText: { color: colors.error, fontFamily: text.bodyM.fontFamily },
  stop: { ...text.bodyM, color: colors.error, fontWeight: '600' },
  action: { ...text.bodyM, color: colors.green700, fontFamily: text.bodyM.fontFamily, fontWeight: '600' },
  retry: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
