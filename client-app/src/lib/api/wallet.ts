import { hasApiBaseUrl } from '@/lib/config';
import { apiRequest } from './client';

/** Server-side saved Mobile Money number. */
export type ServerWalletNumber = {
  id: string;
  label: string | null;
  network: 'MTN' | 'Airtel';
  phone: string;
  isDefault: boolean;
  createdAt: string;
};

/** Fetch the signed-in customer's saved Mobile Money numbers. */
export async function fetchWalletNumbers(): Promise<ServerWalletNumber[]> {
  if (!hasApiBaseUrl) return [];
  const { numbers } = await apiRequest<{ numbers: ServerWalletNumber[] }>('/wallet/numbers');
  return numbers ?? [];
}

/** Save a new Mobile Money number. Returns the server row. */
export async function addWalletNumber(
  network: 'MTN' | 'Airtel',
  phone: string,
  label?: string,
): Promise<ServerWalletNumber> {
  const { number } = await apiRequest<{ number: ServerWalletNumber }>('/wallet/numbers', {
    method: 'POST',
    body: { network, phone, label: label ?? null },
  });
  return number;
}

/** Remove a saved Mobile Money number. */
export async function removeWalletNumber(id: string): Promise<void> {
  if (!hasApiBaseUrl) return;
  await apiRequest(`/wallet/numbers/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
