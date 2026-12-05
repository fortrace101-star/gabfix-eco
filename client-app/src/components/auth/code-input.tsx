import { useState } from 'react';
import { StyleSheet, Text, View, TextInput } from 'react-native';

type CodeInputProps = {
  value: string;
  onChangeText: (text: string) => void;
  codeLength: number;
  error?: string;
  onComplete?: () => void;
};

export function CodeInput({ value, onChangeText, codeLength, error, onComplete }: CodeInputProps) {
  const [focused, setFocused] = useState(false);

  const inputStyle = focused ? [styles.box, styles.inputFocused] : styles.box;

  return (
    <View style={styles.wrap}>
      {Array.from({ length: codeLength }).map((_, i) => {
        const char = value[i] ?? '';
        return (
          <View key={i} style={[styles.box, inputStyle]}>
            <Text style={styles.boxText}>{char}</Text>
          </View>
        );
      })}
      <TextInput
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
        returnKeyType="done"
      />
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', gap: 12, justifyContent: 'center', marginTop: 8 },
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
    borderColor: '#fff',
    backgroundColor: 'rgba(255,255,255,0.7)',
    shadowColor: '#fff',
    shadowOpacity: 0.15,
    shadowRadius: 8,
  },
  boxText: {
    fontSize: 28,
    fontWeight: '600',
    color: '#000',
  },
  hidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  error: {
    marginTop: 10,
    fontSize: 12,
    color: '#ff5b5b',
    textAlign: 'center',
  },
});
