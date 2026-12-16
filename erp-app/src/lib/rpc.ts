import { supabase } from './supabase';

/**
 * Calls a database function that is not in the generated `database.types.ts` yet.
 * The database still checks the caller's role and capability.
 */
export async function callRpc<T = unknown>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ data: T | null; error: { message: string } | null }> {
  const rpc = supabase.rpc as unknown as (
    fn: string,
    params?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc(name, args);
  return { data: (data ?? null) as T | null, error };
}
