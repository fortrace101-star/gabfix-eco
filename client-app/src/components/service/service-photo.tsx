import { Image, type ImageProps } from 'expo-image';
import { useState } from 'react';

import { serviceImage } from '@/config/service-images';
import { resolveRemoteUrl } from '@/lib/config';
import { resolveServicePhotoRemote, knownFailedHashes, rememberRemote } from '@/lib/service-image-cache';

type ServicePhotoProps = {
  slug?: string;
  /** Primary remote override (e.g. the P7 hero image). */
  uri?: string;
  /** Remote catalogue/card image from the services API. */
  cardUri?: string;
  /** Area-specific remote image; wins over `cardUri`. */

  style?: ImageProps['style'];
  contentFit?: ImageProps['contentFit'];
  /** Anchor point for cropping, e.g. { top: '20%' } to keep more of the top of a photo. */
  contentPosition?: ImageProps['contentPosition'];
  transition?: number;
  accessibilityLabel?: string;
  priority?: ImageProps['priority'];
  /** Which field this photo is cached against, so a stale remote stays when the API no longer returns one. */
  cacheField?: 'hero' | 'card';
};

/**
 * One service photo for heroes and cards. The first available remote URL is tried
 * (uri > cardUri); a failed remote load falls back to the bundled photo so a
 * bad response never leaves the slot empty.
 */
export function ServicePhoto({
  slug,
  uri,
  cardUri,

  style,
  contentFit = 'cover',
  contentPosition,
  transition = 160,
  accessibilityLabel,
  priority,
  cacheField,
}: ServicePhotoProps) {
  const [failedUris, setFailedUris] = useState<readonly string[]>([]);
  const failed = knownFailedHashes(failedUris);
  // Catalogue URLs come from the API; a loopback origin must be rewritten to the
  // host the app is running on or a device request fails and the bundled photo wins.
  const field = cacheField ?? 'card';
  const resolvedCandidates = [uri, cardUri].map(resolveRemoteUrl);

  // Decide what remote to show and whether to remember a newly seen one. The decision
  // is pure (no side effects); the side effect (`rememberRemote`) runs only when the API
  // currently returns a remote for this field.
  const { remote, shouldRemember } = resolveServicePhotoRemote(
    slug ?? '',
    field,
    resolvedCandidates.filter((value): value is string => typeof value === 'string'),
    failed,
  );
  const source = (remote ? { uri: remote } : serviceImage(slug)) as ImageProps['source'];

  if (shouldRemember) {
    rememberRemote(slug!, field, remote!);
  }

  if (!source) return null;

  return (
    <Image
      source={source}
      style={style}
      contentFit={contentFit}
      contentPosition={contentPosition}
      transition={transition}
      onError={
        remote ? () => setFailedUris((current) => [...current, remote]) : undefined
      }
      accessibilityLabel={accessibilityLabel}
      accessible={Boolean(accessibilityLabel)}
      cachePolicy="memory-disk"
      priority={priority}
    />
  );
}
