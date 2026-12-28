import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View, TextInput } from 'react-native';

import { colors } from '@/theme';

type CodeInputProps = {
  value: string;
  onChangeText: (text: string) => void;
  codeLength: number;
  error?: string;
  onComplete?: () => void;
};

export function CodeInput({ value, onChangeText, codeLength, error, onComplete }: CodeInputProps) {
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const focusInput = () => inputRef.current?.focus();

  return (
    <View>
      <Pressable
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={`Enter ${codeLength}-digit code`}
        onPress={focusInput}>
        {Array.from({ length: codeLength }).map((_, i) => {
          const char = value[i] ?? '';
          return (
            <View key={i} style={[styles.box, focused && styles.inputFocused]}>
              <Text style={styles.boxText}>{char}</Text>
            </View>
          );
        })}
        {/*
          The input covers the whole row (not a 1x1 corner field), so tapping any
          box focuses it and the keyboard can always be brought back. It stays
          invisible; the boxes above render the digits.
        */}
        <TextInput
          ref={inputRef}
          style={styles.hidden}
          value={value}
          onChangeText={(text) => {
            const trimmed = text.replace(/[^0-9]/g, '').slice(0, codeLength);
            onChangeText(trimmed);
            if (trimmed.length === codeLength && onComplete) onComplete();
          }}
          autoFocus
          keyboardType="number-pad"
          autoCapitalize="characters"
          textContentType="oneTimeCode"
          maxLength={codeLength}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType="done"
        />
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'center',
    marginTop: 8,
    position: 'relative',
  },
  box: {
    width: 52,
    height: 56,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(0,0,0,0.12)',
  },
  inputFocused: {
    borderColor: colors.surface,
    backgroundColor: 'rgba(255,255,255,0.7)',
    shadowColor: colors.surface,
    shadowOpacity: 0.15,
    shadowRadius: 8,
  },
  boxText: {
    fontSize: 28,
    fontWeight: '600',
    color: colors.text,
  },
  hidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
  error: {
    marginTop: 10,
    fontSize: 12,
    color: colors.error,
    textAlign: 'center',
  },
});
