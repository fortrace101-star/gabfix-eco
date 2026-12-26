import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ServicePhoto } from '@/components/service/service-photo';
import { serviceImagePosition, servicePriceLabel, type Service } from '@/config/services';
import { colors, font, text } from '@/theme';

/** Compact Justlife-style service card: wide short photo with the name and price below. */
export function ServiceCard({ service, width }: { service: Service; width: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${service.name}. ${servicePriceLabel(service)}`}
      onPress={() =>
        router.push({ pathname: '/service/[slug]', params: { slug: service.slug } })
      }
      style={({ pressed }) => [{ width }, pressed && styles.pressed]}>
      <View style={styles.media}>
        <ServicePhoto
          slug={service.slug}
          cardUri={service.cardImage}
          style={StyleSheet.absoluteFill}
          contentPosition={serviceImagePosition(service.imageFocus)}
          cacheField="card"
        />
        {service.tag ? (
          <View style={styles.tag}>
            <Text style={styles.tagText}>{service.tag}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.name} maxFontSizeMultiplier={1.2} numberOfLines={2}>
        {service.name}
      </Text>
      <Text style={styles.price} maxFontSizeMultiplier={1.2} numberOfLines={1}>
        {servicePriceLabel(service)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  media: {
    aspectRatio: 1.96,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: colors.green100,
  },
  name: {
    ...text.bodyM,
    fontFamily: font.bodySemi,
    fontSize: 14,
    lineHeight: 19,
    color: colors.text,
    marginTop: 6,
  },
  price: {
    ...text.caption,
    fontFamily: font.bodySemi,
    color: colors.green700,
    marginTop: 2,
  },
  tag: {
    position: 'absolute',
    top: 8,
    left: 8,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    backgroundColor: colors.yellow500,
    justifyContent: 'center',
  },
  tagText: { fontFamily: font.bodySemi, fontSize: 11, lineHeight: 14, color: colors.green900 },
});
