import { StyleSheet, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { STAGE_STEPS, type Stage } from '@/lib/job-stage';
import { colors, font, radius, space, text } from '@/theme';

const STAGE_INDEX: Record<Stage, number> = {
  assigned: 0,
  on_the_way: 1,
  working: 2,
  done: 3,
  closed: 3,
};

/** Assigned → On the way → Working → Done. Status is never colour alone. */
export function StageProgress({ stage }: { stage: Stage }) {
  const current = STAGE_INDEX[stage];

  return (
    <View
      style={styles.row}
      accessibilityRole="progressbar"
      accessibilityLabel={`Job stage ${current + 1} of 4: ${STAGE_STEPS[current]}`}>
      {STAGE_STEPS.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <View key={label} style={styles.step}>
            {index > 0 ? <View style={[styles.line, index <= current && styles.lineDone]} /> : null}
            <View
              style={[
                styles.dot,
                done && styles.dotDone,
                active && styles.dotActive,
              ]}>
              {done ? (
                <Check size={12} color={colors.surface} strokeWidth={3} />
              ) : (
                <Text style={[styles.dotText, active && styles.dotTextActive]}>{index + 1}</Text>
              )}
            </View>
            <Text
              style={[styles.label, (done || active) && styles.labelOn, active && styles.labelActive]}
              numberOfLines={2}>
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: space[2] },
  step: { flex: 1, alignItems: 'center', gap: 4, position: 'relative' },
  line: {
    position: 'absolute',
    top: 11,
    left: '-50%',
    right: '50%',
    height: 2,
    backgroundColor: colors.border,
  },
  lineDone: { backgroundColor: colors.green500 },
  dot: {
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotDone: { backgroundColor: colors.green500, borderColor: colors.green500 },
  dotActive: { backgroundColor: colors.yellow500, borderColor: colors.yellow600 },
  dotText: { ...text.caption, fontFamily: font.bodySemi, color: colors.textMuted },
  dotTextActive: { color: colors.green900 },
  label: { ...text.caption, fontSize: 11, textAlign: 'center', color: colors.textMuted },
  labelOn: { color: colors.green700 },
  labelActive: { fontFamily: font.bodySemi, color: colors.green900 },
});
