import { useCallback, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView, KeyboardAvoidingView } from 'react-native-keyboard-controller';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

type Props = {
  children: ReactNode;
  /** Pinned below the scrolling area, for the sheet's primary action. */
  footer?: ReactNode;
  scrollable?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
};

/**
 * Scroll body for content inside a `Modal` (S1 12.2). A modal is its own window, so it
 * needs its own keyboard wrapper rather than the screen-level `KeyboardScreen`.
 * A field is pulled up the moment it gains focus (and again once the keyboard has
 * finished animating in), sitting above the keyboard with a small gap below it.
 * The safe-area bottom inset stays on the sheet itself and is added once.
 */
export function KeyboardSheetBody({
  children,
  footer,
  scrollable = true,
  contentContainerStyle,
  style,
}: Props) {
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const assureVisible = useCallback(() => {
    scrollRef.current?.assureFocusedInputVisible();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => scrollRef.current?.assureFocusedInputVisible(), 320);
  }, []);

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.root, style]}>
      <View style={styles.body} onFocus={assureVisible}>
        {scrollable ? (
          <KeyboardAwareScrollView
            ref={scrollRef}
            bottomOffset={16}
            contentContainerStyle={contentContainerStyle}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.body}>
            {children}
          </KeyboardAwareScrollView>
        ) : (
          <View style={[styles.body, contentContainerStyle]}>{children}</View>
        )}
      </View>
      {footer}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flexShrink: 1 },
  body: { flexShrink: 1 },
});
