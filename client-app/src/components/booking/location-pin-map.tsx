import { Platform, StyleSheet, View } from 'react-native';

import { colors, radius } from '@/theme';
import { hasNativeTrackingMap } from '@/components/booking/tracking-map';

type Props = {
  lat: number;
  lng: number;
  onPinChange: (point: { lat: number; lng: number }) => void;
};

type Maps = {
  default?: React.ComponentType<Record<string, unknown>>;
  Marker?: React.ComponentType<Record<string, unknown>>;
  PROVIDER_GOOGLE?: unknown;
};

export function LocationPinMap({ lat, lng, onPinChange }: Props) {
  if (!hasNativeTrackingMap()) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const maps = require('react-native-maps') as Maps;
  const MapView = maps.default;
  const Marker = maps.Marker;
  if (!MapView || !Marker) return null;

  return (
    <View
      style={styles.wrap}
      accessibilityLabel="Map preview. Drag the pin to adjust your location."
    >
      <MapView
        style={StyleSheet.absoluteFill}
        region={{ latitude: lat, longitude: lng, latitudeDelta: 0.006, longitudeDelta: 0.006 }}
        provider={Platform.OS === 'android' ? maps.PROVIDER_GOOGLE : undefined}
        scrollEnabled={false}
        zoomEnabled={false}
        pitchEnabled={false}
        rotateEnabled={false}
      >
        <Marker
          draggable
          coordinate={{ latitude: lat, longitude: lng }}
          onDragEnd={(event: { nativeEvent: { coordinate: { latitude: number; longitude: number } } }) =>
            onPinChange({
              lat: event.nativeEvent.coordinate.latitude,
              lng: event.nativeEvent.coordinate.longitude,
            })
          }
        />
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: 160, borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.green50 },
});
