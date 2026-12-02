import * as FileSystem from 'expo-file-system/legacy';

import { requestReviewPhotoTargets } from '@/lib/api/reviews';
import { hasApiBaseUrl } from '@/lib/config';

/** A photo picked on the rate screen, before it leaves the device. */
export type LocalReviewPhoto = {
  uri: string;
  contentType: string;
  bytes: number;
};

/**
 * Uploads review photos to the private `review-media` bucket: ask the API for one
 * signed link per photo, PUT the bytes, then hand the stored paths to the review.
 * A photo that fails to upload is skipped (the rating still goes through), which
 * matches the "optional" label on the screen.
 */
export async function uploadReviewPhotos(
  bookingId: string,
  photos: LocalReviewPhoto[],
): Promise<string[]> {
  if (!hasApiBaseUrl || photos.length === 0) return [];

  const targets = await requestReviewPhotoTargets(
    bookingId,
    photos.map((photo) => ({ contentType: photo.contentType, bytes: photo.bytes })),
  );
  if (!targets) return [];

  const paths: string[] = [];
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    const photo = photos[index];
    if (!target || !photo) continue;
    try {
      const result = await FileSystem.uploadAsync(target.uploadUrl, photo.uri, {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: { 'Content-Type': photo.contentType, 'x-upsert': 'true' },
      });
      if (result.status >= 200 && result.status < 300) paths.push(target.path);
    } catch {
      // Skip this photo; the review is not blocked by a failed attachment.
    }
  }
  return paths;
}
