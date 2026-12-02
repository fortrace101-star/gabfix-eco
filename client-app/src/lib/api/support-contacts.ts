import { apiRequest } from '@/lib/api/client';
import { supportContact } from '@/config/support-contact';
import { buildSupport } from '@/lib/support';

/**
 * Fetch the stored support contacts from the API (operations_settings, public columns).
 * Falls back to the bundled support-contact.ts config when the API is unavailable or the
 * row has never been written.
 *
 * The API route GET /api/support/contacts returns { support_phone, support_whatsapp,
 * support_email, support_hours } or 404 when no row exists. Any authenticated user can
 * read it (RLS: public columns are open to authenticated); the internal cash/auto-assign
 * flags are not exposed.
 */
export type SupportContactsApiResponse = {
  support_phone: string;
  support_whatsapp: string;
  support_email: string;
  support_hours: string;
};

export async function fetchSupportContacts(): Promise<ReturnType<typeof buildSupport>> {
  if (!__HAS_API__) {
    return buildSupport(supportContact);
  }
  try {
    const row = await apiRequest<SupportContactsApiResponse>('/support/contacts');
    return buildSupport({
      callNumber: row.support_phone,
      whatsappNumber: row.support_whatsapp,
      email: row.support_email,
      hours: row.support_hours,
    });
  } catch {
    return buildSupport(supportContact);
  }
}

const __HAS_API__ = Boolean(process.env.EXPO_PUBLIC_API_BASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL);
