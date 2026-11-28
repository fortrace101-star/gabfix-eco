import { hasApiBaseUrl } from '@/lib/config';
import { apiRequest } from '@/lib/api/client';

export type ReferralStage = 'invited' | 'joined' | 'booked' | 'rewards';

export type Referral = {
  id: string;
  code: string;
  status: string;
  stage: ReferralStage;
  name: string;
  phoneMasked: string;
  joinedAtISO: string;
  rewardUGX: number;
};

export type ReferralCredit = {
  id: string;
  amount: number;
  kind: string;
  note: string | null;
  createdAt: string;
};

export type ReferralList = {
  code: string;
  referrals: Referral[];
  credits: ReferralCredit[];
};

/** GET /referrals – own code, friends who shared the code and the credit ledger. */
export async function fetchReferrals(): Promise<ReferralList | null> {
  if (!hasApiBaseUrl) return null;
  try {
    return await apiRequest<ReferralList>('/referrals');
  } catch {
    return null;
  }
}

/** POST /referrals/redeem – turn a friend's code into a joined referral. */
export async function redeemReferralCode(
  code: string,
): Promise<{ found: boolean; referralId?: string; stage?: string; message?: string }> {
  if (!hasApiBaseUrl) return { found: false };
  try {
    return await apiRequest<{
      found: boolean;
      referralId?: string;
      stage?: string;
      message?: string;
    }>('/referrals/redeem', { method: 'POST', body: { code } });
  } catch {
    return { found: false, message: 'referral_unavailable' };
  }
}
