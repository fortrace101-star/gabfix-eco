# GabFix service cards: Justlife card size

Proposed client app change for review · 25 December 2026

## Summary

Resize GabFix service cards to match Justlife: a wide, short photo with the name underneath, in rows that scroll sideways. Each card goes from about 230 dp tall to about 135 dp, so customers see far more services without scrolling.

This changes the client app only. The home feed already sends the services and categories needed.

## Size comparison

These are estimates measured from your two screenshots, on a screen about 414 dp wide.

| Measure | GabFix now (Home) | Justlife target |
| --- | --- | --- |
| Card width | 185 dp | 178 dp |
| Photo height | 168 dp | 91 dp |
| Photo shape (width to height) | 1.1 to 1 | 1.96 to 1 |
| Gap between cards | 12 dp | 8 dp |
| Corner radius | 20 dp | 8 dp |
| Layout | Two-column grid | Sideways row, just over 2 cards visible |
| Card background and shadow | White with shadow | None |

The width barely changes. The difference is mostly the photo height and the white panel under it.

## New card design

- **Width:** 43% of the screen width, so it scales on smaller phones (about 155 dp on a 360 dp screen).
- **Photo:** shape 1.96 to 1, corner radius 8 dp.
- **Name:** below the photo, 6 dp gap, 14 px semibold, up to two lines.
- **Price:** kept under the name in green. Justlife shows none, but your customers currently see the price before tapping.
- **Tag:** “Popular” or “New service” stays on the top left of the photo.
- **Tagline and arrow:** removed from the Services tab cards. The tagline remains in the service data.

## Screen layouts

**Home** (`src/app/(tabs)/home.tsx`): the balance card and promo banner stay. The Most popular grid becomes a sideways row, followed by one row per category, each with its title and **See all**.

**Services tab** (`src/app/(tabs)/services.tsx`): with **All** selected, show one row per category. With one category selected, show a two-column grid of the same small cards. The show more and show less control is no longer needed.

Search results and the service detail page stay as they are.

## Code changes

Home and Services each draw their own card today. Replace both with one component, `src/components/service/service-card.tsx`.

```tsx
export function ServiceCard({ service, width }: { service: Service; width: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${service.name}. ${servicePriceLabel(service)}`}
      onPress={() =>
        router.push({ pathname: '/service/[slug]', params: { slug: service.slug } })
      }
      style={({ pressed }) => [{ width }, pressed && { opacity: 0.85 }]}>
      <View style={styles.media}>
        <ServicePhoto
          slug={service.slug}
          cardUri={service.cardImage}
          style={StyleSheet.absoluteFill}
          contentPosition={{ top: '20%' }}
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
```

The `media` style is `aspectRatio: 1.96`, `borderRadius: 8`, `overflow: 'hidden'`. The other text and tag styles carry over from the current cards.

Other edits:

1. `service-photo.tsx`: accept a `contentPosition` prop and pass it to the image.
2. `home.tsx`: replace `popularWidth` with `Math.round(width * 0.43)`, build the rows from `homeFeed.services` and `homeFeed.categories` with the bundled lists as fallback, and remove the old `popular` card styles.
3. `services.tsx`: remove the local `ServiceCard`, `COLLAPSED_COUNT` and the expand state.
4. Rows: use a horizontal `FlatList` with an 8 dp gap and 16 dp side padding.

## Photos

The shorter shape trims the top and bottom of each photo. The bundled photos are 3 to 2, so about a quarter of their height is lost. Heads near the top edge are the main risk, which is why the code keeps more of the upper part.

Check every service photo on a phone. For new uploads, use landscape images around 1200 × 610 with space above the person’s head.

## Acceptance checks

- Just over two cards are visible in a row on 360 dp and 414 dp screens.
- No face is cut off in any service photo.
- Long names and hourly prices stay readable with large system text.
- Each card opens the correct service.
- A category with no active services shows no row.

## To confirm

- Keep the price on the card? This proposal keeps it.
- Should Home show every category, or only a few? This proposal shows every category.
