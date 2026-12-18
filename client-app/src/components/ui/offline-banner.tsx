import { Wifi, WifiOff } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNetworkState } from '@/hooks/use-network-state';
import { supportsNativeDriver } from '@/lib/animation';
import { colors, duration, font, z } from '@/theme';

type BannerKind = 'offline' | 'online';

/** The offline notice shows briefly when the connection drops, then hides. */
const OFFLINE_VISIBLE_MS = 4000;
/** "Back online" confirms the recovery, then hides. */
const ONLINE_VISIBLE_MS = 2500;

/** P26 network banner driven by the device network state. */
export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const network = useNetworkState();
  const reducedMotion = useReducedMotion();
  const isOffline = network.isConnected === false || network.isInternetReachable === false;
  const [visible, setVisible] = useState<BannerKind | null>(() => (isOffline ? 'offline' : null));
  const [rendered, setRendered] = useState<BannerKind | null>(() => (isOffline ? 'offline' : null));
  const previousOffline = useRef(isOffline);
  const [progress] = useState(() => new Animated.Value(isOffline ? 1 : 0));

  // Only a change in connection shows a message: going offline shows the
  // warning, coming back shows the short confirmation.
  useEffect(() => {
    const wasOffline = previousOffline.current;
    previousOffline.current = isOffline;
    if (wasOffline === isOffline) return;
    setVisible(isOffline ? 'offline' : 'online');
  }, [isOffline]);

  useEffect(() => {
    if (!visible) {
      if (reducedMotion) {
        progress.setValue(0);
        setRendered(null);
        return;
      }
      Animated.timing(progress, {
        toValue: 0,
        duration: duration.base,
        useNativeDriver: supportsNativeDriver,
      }).start(() => setRendered(null));
      return;
    }

    setRendered(visible);
    if (reducedMotion) {
      progress.setValue(1);
    } else {
      Animated.timing(progress, {
        toValue: 1,
        duration: duration.base,
        useNativeDriver: supportsNativeDriver,
      }).start();
    }
    const timer = setTimeout(
      () => setVisible(null),
      visible === 'offline' ? OFFLINE_VISIBLE_MS : ONLINE_VISIBLE_MS,
    );
    return () => clearTimeout(timer);
  }, [visible, progress, reducedMotion]);

  if (!rendered) return null;
  const offline = rendered === 'offline';

  return (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      style={[
        styles.banner,
        offline ? styles.offline : styles.online,
        {
          top: insets.top,
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [-32, 0],
              }),
            },
          ],
        },
      ]}>
      {offline ? (
        <WifiOff size={16} color={colors.yellow500} strokeWidth={2.2} />
      ) : (
        <Wifi size={16} color={colors.yellow500} strokeWidth={2.2} />
      )}
      <Text style={styles.label} maxFontSizeMultiplier={1.2}>
        {offline ? "You're offline" : 'Back online'}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 32,
    backgroundColor: colors.green900,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    zIndex: z.toast,
  },
  offline: {
    backgroundColor: colors.green900,
  },
  online: {
    backgroundColor: colors.green500,
  },
  label: {
    color: colors.surface,
    fontFamily: font.bodySemi,
    fontSize: 12,
    lineHeight: 16,
  },
});
