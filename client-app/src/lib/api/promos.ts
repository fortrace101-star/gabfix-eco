import { hasApiBaseUrl } from '@/lib/config';
import { apiRequest } from '@/lib/api/client';

/** `GET /promos` – active dashboard promos the customer can redeem. */
export type Promo = {
  id: string;
  code: string;
  title: string;
  caption: string;
  kind: 'percent' | 'fixed';
  value: number;
  /** Which services the code discounts; the API hides codes the caller used up. */
  scope?: 'all' | 'category' | 'services';
  serviceCategory?: string | null;
  serviceSlugs?: string[];
  /** A representative service for the "use this promo" shortcut, when scoped. */
  serviceSlug: string | null;
  active: boolean;
  showOnDashboard: boolean;
  expiresAt?: string | null;
  uses: number;
};

export async function getDashboardPromos(): Promise<readonly Promo[]> {
  if (!hasApiBaseUrl) return [];
  const data = await apiRequest<{ promos?: Promo[] }>('/promos');
  return (data?.promos ?? []).filter((p) => p.showOnDashboard) as readonly Promo[];
}

export async function validatePromo(
  code: string,
  subtotal: number,
  serviceSlug: string,
): Promise<{ valid: boolean; reason?: string; discount?: number; title?: string }> {
  if (!hasApiBaseUrl) return { valid: false, reason: 'promo_not_configured' };
  const data = await apiRequest<{
    valid: boolean;
    code?: string;
    title?: string;
    discount?: number;
    reason?: string;
  }>(`/promos/${encodeURIComponent(code.toUpperCase())}?subtotal=${Math.round(subtotal)}${serviceSlug ? `&serviceSlug=${serviceSlug}` : ''}`);
  return data ?? { valid: false, reason: 'promo_no_response' };
}

