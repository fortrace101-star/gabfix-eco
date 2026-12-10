import { supabase } from './supabase';

/**
 * Roster photos live in the public `technician-photos` bucket so the customer app
 * can load them without a signed URL. The desk (owner or manager) uploads the file
 * and the path is stored on `technician_profiles.photo_path`.
 */

const BUCKET = 'technician-photos';
const MAX_BYTES = 2 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

export function technicianPhotoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Uploads one photo and returns its object path, ready for `photo_path`. */
export async function uploadTechnicianPhoto(file: File): Promise<string> {
  if (!ACCEPTED.includes(file.type)) {
    throw new Error('Use a JPEG, PNG or WebP photo.');
  }
  if (file.size > MAX_BYTES) {
    throw new Error('Keep the photo under 2 MB.');
  }

  const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const path = `technicians/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type,
  });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}

/** Desk: sets or clears the photo the customer sees. */
export async function setTechnicianPhoto(technicianId: string, path: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_technician_photo', {
    p_technician: technicianId,
    p_path: path,
  });
  if (error) throw new Error(error.message);
}
