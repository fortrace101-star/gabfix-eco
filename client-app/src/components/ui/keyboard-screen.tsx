import { useCallback, useEffect, useRef } from 'react';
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
  /** Gap (dp of clear space) kept between the focused field's bottom edge and the keyboard. */
  bottomOffset?: number;
  /** Optional ref for screens that need to scroll to a specific section. */
  scrollRef?: Ref<KeyboardAwareScrollViewRef>;
};

/**
 * Replaces the per-screen `KeyboardAvoidingView` + `ScrollView` pairs (S1 12.2).
 * The focused field is scrolled clear of the keyboard with a 24 dp gap below it, taps
 * stay live while the keyboard is open and dragging dismisses it. A field is pulled up
 * the moment it gains focus (and again once the keyboard has finished animating in),
 * not only after typing starts.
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
      if (typeof scrollRef === 'function') scrollRef(node);
      else if (scrollRef && typeof scrollRef === 'object') {
        (scrollRef as React.MutableRefObject<KeyboardAwareScrollViewRef | null>).current = node;
      }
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
    // Second pass once the keyboard animation settles, so the field lands above it with the gap.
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
