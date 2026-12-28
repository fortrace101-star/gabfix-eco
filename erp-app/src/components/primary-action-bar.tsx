import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { colors, space, text } from '@/theme';

type PrimaryActionBarProps = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** Extra controls shown above the main button, e.g. Call, Message, Directions. */
  secondary?: ReactNode;
  /** Short note under the secondary row, e.g. offline state. */
  helper?: string | null;
};

/** The one fixed main action at the bottom of a job screen, within thumb reach. */
export function PrimaryActionBar({
  label,
  onPress,
  loading,
  disabled,
  secondary,
  helper,
}: PrimaryActionBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space[3]) }]}>
      {secondary ? <View style={styles.secondary}>{secondary}</View> : null}
      {helper ? <Text style={styles.helper}>{helper}</Text> : null}
      <Button label={label} onPress={onPress} loading={loading} disabled={disabled} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingHorizontal: space[4],
    paddingTop: space[3],
    gap: space[2],
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  secondary: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  helper: { ...text.caption, color: colors.yellow800, textAlign: 'center' },
});
