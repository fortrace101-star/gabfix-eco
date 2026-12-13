import { useCallback, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

type Props = {
  children: ReactNode;
  /** Pinned below the scroll area, for a sticky action bar. */
  footer?: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  /** Gap (dp of clear space) kept between the focused field's bottom edge and the keyboard. */
  bottomOffset?: number;
  /** Optional callback ref for screens that need to scroll to a specific section. */
  scrollRef?: (node: KeyboardAwareScrollViewRef | null) => void;
};

/**
 * Scroll body that keeps the focused field clear of the keyboard: the field is
 * scrolled to sit just above the keyboard with a 24 dp gap below it, taps stay live
 * while the keyboard is open and dragging dismisses it. Pulls the field up the moment
 * it gains focus (and again once the keyboard has finished animating in). Mirrors the
 * customer app's `KeyboardScreen`.
 */
export function KeyboardScreen({
  children,
  footer,
  contentContainerStyle,
  style,
  bottomOffset = 24,
  scrollRef,
}: Props) {
  const internalRef = useRef<KeyboardAwareScrollViewRef>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setRef = useCallback(
    (node: KeyboardAwareScrollViewRef | null) => {
      internalRef.current = node;
      scrollRef?.(node);
    },
    [scrollRef],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const assureVisible = useCallback(() => {
    internalRef.current?.assureFocusedInputVisible();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => internalRef.current?.assureFocusedInputVisible(), 320);
  }, []);

  return (
    <View style={[styles.root, style]} onFocus={assureVisible}>
      <KeyboardAwareScrollView
        ref={setRef}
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
