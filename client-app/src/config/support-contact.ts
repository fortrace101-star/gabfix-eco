/**
 * Raw customer support contact values (fallback for when the API is unavailable).
 *
 * The live source of truth is the `operations_settings` row in Supabase, which the
 * admin console writes via `saveOperationsSettings`. The client-app reads these values
 * from `GET /api/support/contacts` (any authenticated user; RLS exposes only the public
 * columns). When the API is unreachable or the row has never been written, this config
 * is the fallback.
 *
 * Keep in sync with what customers should see in mobile and admin.
 */
export const supportContact = {
  callNumber: '0793195401',
  whatsappNumber: '0752777773',
  email: 'gabfixuganda@gmail.com',
  hours: 'Open 7 days · 7:00 am – 9:00 pm',
} as const;
