import { X } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { colors, radius, space } from '@/theme';

type Props = {
  /** 0 to 1. */
  progress: number;
  onCancel: () => void;
  size?: number;
  accessibilityLabel?: string;
};

/**
 * Upload ring shown over a photo or video that is still going up. The X in the
 * middle cancels the upload, like the standard chat apps do.
 */
export function UploadProgress({ progress, onCancel, size = 56, accessibilityLabel }: Props) {
  const stroke = 3;
  const radiusValue = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radiusValue;
  const clamped = Math.min(1, Math.max(0, progress));

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radiusValue}
            stroke={colors.surface}
            strokeOpacity={0.35}
            strokeWidth={stroke}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radiusValue}
            stroke={colors.surface}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={circumference * (1 - clamped)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? 'Cancel upload'}
          hitSlop={8}
          onPress={onCancel}
          style={styles.cancel}>
          <X size={18} color={colors.surface} strokeWidth={2.6} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.32)',
    borderRadius: radius.input,
  },
  cancel: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[1],
  },
});
