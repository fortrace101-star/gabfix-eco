import { supabase } from './supabase';

/**
 * Calls a database function that is not in the generated `database.types.ts` yet.
 * The database still checks the caller's role and capability.
 */
export async function callRpc<T = unknown>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ data: T | null; error: { message: string } | null }> {
  // Keep the method bound to the client: taking `rpc` off the client loses
  // `this` and Supabase throws `Cannot read properties of undefined (reading 'rest')`.
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    fn: string,
    params?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc(name, args);
  return { data: (data ?? null) as T | null, error };
}
