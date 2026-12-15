import { supabase } from './supabase';

/**
 * The Team page keeps the list to a name and a role, and edits the rest of an
 * account in a profile dialog. Skills and photos already had owner RPCs; the name
 * needed one too, so this module holds the name write and the roster photo read.
 */

/** Owner: correct a staff member's name. The technician display name follows it. */
export async function setStaffName(profileId: string, fullName: string): Promise<string> {
  const { data, error } = await supabase.rpc('set_staff_name', {
    p_profile: profileId,
    p_full_name: fullName,
  });
  if (error) throw new Error(error.message);
  return data ?? fullName.trim();
}

/** Roster photo paths, keyed by technician profile id. */
export async function loadTechnicianPhotos(): Promise<Record<string, string | null>> {
  const { data, error } = await supabase.from('technician_profiles').select('user_id, photo_path');
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((row) => [row.user_id, row.photo_path]));
}
