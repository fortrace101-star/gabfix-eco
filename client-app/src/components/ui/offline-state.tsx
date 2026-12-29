import { WifiOff } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { colors, radius, space, text } from '@/theme';

const DEFAULT_BODY =
  'Connect to load the latest services and prices. Saved details show when available.';

type PageProps = {
  title?: string;
  body?: string;
  onRetry?: () => void;
  retryLoading?: boolean;
};

/** Full-screen offline page, shown when there is nothing cached yet. */
export function OfflineState({
  title = "You're offline",
  body = DEFAULT_BODY,
  onRetry,
  retryLoading,
}: PageProps) {
  return (
    <View style={styles.root}>
      <View style={styles.iconCircle}>
        <WifiOff size={48} color={colors.green700} strokeWidth={1.8} />
      </View>
      <Text style={styles.title} maxFontSizeMultiplier={1.3}>
        {title}
      </Text>
      <Text style={styles.body} maxFontSizeMultiplier={1.3}>
        {body}
      </Text>
      {onRetry ? (
        <View style={styles.action}>
          <Button label="Try again" onPress={onRetry} loading={retryLoading} />
        </View>
      ) : null}
    </View>
  );
}

type NoticeProps = {
  message?: string;
};

/** Small inline signal shown above cached prices and details while offline. */
export function OfflineNotice({ message = "You're offline. Showing saved prices and details." }: NoticeProps) {
  return (
    <View style={styles.notice} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <WifiOff size={16} color={colors.green700} strokeWidth={2} />
      <Text style={styles.noticeText} maxFontSizeMultiplier={1.2}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[6],
    paddingVertical: space[8],
    gap: space[2],
  },
  iconCircle: {
    width: 96,
    height: 96,
    borderRadius: radius.pill,
    backgroundColor: colors.green50,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space[2],
  },
  title: { ...text.h3, textAlign: 'center' },
  body: { ...text.bodyM, color: colors.textMuted, textAlign: 'center', maxWidth: 300 },
  action: { alignSelf: 'stretch', gap: space[2], marginTop: space[4] },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    backgroundColor: colors.warningBg,
    borderRadius: radius.input,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
  },
  noticeText: {
    ...text.caption,
    color: colors.text,
    flex: 1,
  },
});
