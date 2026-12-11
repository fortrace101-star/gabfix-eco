import type { ReactNode, Ref } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

type Props = {
  children: ReactNode;
  /** Pinned below the scroll area, for a sticky action bar. */
  footer?: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  /** Gap kept between the focused field and the keyboard. */
  bottomOffset?: number;
  /** Optional ref for screens that need to scroll to a specific section. */
  scrollRef?: Ref<KeyboardAwareScrollViewRef>;
};

/**
 * Scroll body that keeps the focused field clear of the keyboard: the field is
 * scrolled to sit just above the keyboard with a 24 dp gap, taps stay live while
 * the keyboard is open and dragging dismisses it. Mirrors the customer app's
 * `KeyboardScreen`.
 */
export function KeyboardScreen({
  children,
  footer,
  contentContainerStyle,
  style,
  bottomOffset = 24,
  scrollRef,
}: Props) {
  return (
    <View style={[styles.root, style]}>
      <KeyboardAwareScrollView
        ref={scrollRef}
        bottomOffset={bottomOffset}
        contentContainerStyle={contentContainerStyle}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.body}>
        {children}
      </KeyboardAwareScrollView>
      {footer}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { flex: 1 },
});
