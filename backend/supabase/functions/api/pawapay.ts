import type { GatewayEvent, PaymentGateway } from './payment-gateway.ts';

const PROVIDERS: Record<string, string> = {
  mtn_momo: 'MTN_MOMO_UGA',
  airtel_money: 'AIRTEL_OAPI_UGA',
};

const REASONS: Record<string, string> = {
  PAYMENT_NOT_APPROVED: 'The payment was not approved on your phone.',
  INSUFFICIENT_BALANCE: 'Your mobile money balance is too low.',
  PAYER_LIMIT_REACHED: 'Your wallet has reached its transaction limit.',
  PAYER_NOT_FOUND: 'That number has no mobile money wallet on this network.',
  INVALID_PHONE_NUMBER: 'That phone number is not valid for this network.',
  AMOUNT_OUT_OF_BOUNDS: 'That amount is outside the mobile money limits.',
  PROVIDER_TEMPORARILY_UNAVAILABLE: 'This network is unavailable right now. Try again later.',
};
const explain = (code?: string) => REASONS[code ?? ''] ?? 'The payment did not go through.';

/** 07XXXXXXXX, 7XXXXXXXX or 2567XXXXXXXX become 2567XXXXXXXX. */
export const toMsisdn = (phone: string): string | null => {
  const match = phone.replace(/\D/g, '').match(/^(?:256|0)?(7\d{8})$/);
  return match ? `256${match[1]}` : null;
};

export type PawaPayConfig = { token: string; baseUrl: string };

export function pawaPayConfig(): PawaPayConfig {
  const token = Deno.env.get('PAWAPAY_API_TOKEN');
  const baseUrl = Deno.env.get('PAWAPAY_BASE_URL');
  if (!token || !baseUrl) {
    throw new Error('PAWAPAY_API_TOKEN and PAWAPAY_BASE_URL are required when PAYMENT_PROVIDER=pawapay');
  }
  return { token, baseUrl: baseUrl.replace(/\/$/, '') };
}

async function call(config: PawaPayConfig, path: string, init: RequestInit = {}) {
  const response = await fetch(`${config.baseUrl}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  return { http: response.status, body: (await response.json().catch(() => null)) as any };
}

/** 'unknown' means check the status later; never treat it as failed. */
export async function initiateRefund(
  config: PawaPayConfig, refundId: string, depositId: string, amount: number,
): Promise<'sent' | 'rejected' | 'unknown'> {
  try {
    const { body } = await call(config, '/v2/refunds', {
      method: 'POST',
      body: JSON.stringify({ refundId, depositId, amount: String(amount), currency: 'UGX' }),
    });
    if (body?.status === 'ACCEPTED' || body?.status === 'DUPLICATE_IGNORED') return 'sent';
    if (body?.status === 'REJECTED') {
      console.error('[pawapay] refund rejected', refundId, body.failureReason);
      return 'rejected';
    }
  } catch (error) {
    console.error('[pawapay] refund unclear', refundId, error);
  }
  return 'unknown';
}

export async function refundState(
  config: PawaPayConfig, refundId: string,
): Promise<'refunded' | 'failed' | 'open'> {
  const { http, body } = await call(config, `/v2/refunds/${encodeURIComponent(refundId)}`);
  if (http !== 200) throw new Error(`PawaPay refund check failed: HTTP ${http}`);
  if (body?.status === 'NOT_FOUND' || body?.data?.status === 'FAILED') return 'failed';
  return body?.data?.status === 'COMPLETED' ? 'refunded' : 'open';
}

/** PawaPay allows 4-22 chars. Use "GBX-XXXX [Name]"; cut the name to fit. */
export function pawaPayCustomerMessage(bookingReference: string, customerName?: string | null): string {
  const ref = bookingReference.trim();
  const name = (customerName ?? '').trim().replace(/\s+/g, ' ');
  if (!name) return ref.slice(0, 22);
  const full = `${ref} [${name}]`;
  if (full.length <= 22) return full;
  const room = 22 - ref.length - 3; // " [" + "]"
  if (room <= 0) return ref.slice(0, 22);
  return `${ref} [${name.slice(0, room).trimEnd()}]`;
}

export function createPawaPayGateway(config: PawaPayConfig): PaymentGateway {
  /** null means still open. Only PawaPay's own answer closes a payment. */
  async function lookup(id: string): Promise<GatewayEvent | null> {
    const { http, body } = await call(config, `/v2/deposits/${encodeURIComponent(id)}`);
    if (http !== 200) throw new Error(`PawaPay status check failed: HTTP ${http}`);
    if (body?.status === 'NOT_FOUND') {
      return { providerReference: id, status: 'failed', amount: 0, reason: 'The request never reached the network.' };
    }
    const deposit = body?.data;
    if (deposit?.status === 'COMPLETED') {
      if (deposit.currency !== 'UGX') throw new Error(`PawaPay collected ${deposit.currency}, expected UGX`);
      return { providerReference: id, status: 'paid', amount: Number(deposit.amount) };
    }
    if (deposit?.status === 'FAILED') {
      return { providerReference: id, status: 'failed', amount: 0, reason: explain(deposit.failureReason?.failureCode) };
    }
    return null; // ACCEPTED, PROCESSING, IN_RECONCILIATION or anything new
  }

  return {
    name: 'pawapay',
    supports: (method) => method in PROVIDERS,

    async createIntent(input) {
      const id = input.intentId; // UUIDv4, already saved on the intent row
      const base = {
        provider: 'pawapay',
        providerReference: id,
        instructions: `Approve the UGX ${input.amount.toLocaleString('en-UG')} prompt on your phone with your mobile money PIN.`,
      };
      const msisdn = toMsisdn(input.phone ?? '');
      if (!msisdn) return { ...base, status: 'failed', reason: explain('INVALID_PHONE_NUMBER') };

      try {
        const { body } = await call(config, '/v2/deposits', {
          method: 'POST',
          body: JSON.stringify({
            depositId: id,
            amount: String(input.amount),
            currency: 'UGX',
            payer: { type: 'MMO', accountDetails: { phoneNumber: msisdn, provider: PROVIDERS[input.method] } },
            clientReferenceId: input.bookingReference,
            customerMessage: pawaPayCustomerMessage(input.bookingReference, input.customerName),
          }),
        });
        if (body?.status === 'ACCEPTED' || body?.status === 'DUPLICATE_IGNORED') {
          return { ...base, status: 'pending' };
        }
        if (body?.status === 'REJECTED') {
          console.error('[pawapay] rejected', id, body.failureReason);
          return { ...base, status: 'failed', reason: explain(body.failureReason?.failureCode) };
        }
      } catch (error) {
        console.error('[pawapay] initiation unclear', id, error);
      }

      // Timeout or UNKNOWN_ERROR: the deposit may exist, so ask before deciding.
      try {
        const event = await lookup(id);
        if (event?.status === 'failed') return { ...base, status: 'failed', reason: event.reason };
      } catch (error) {
        console.error('[pawapay] status unknown, leaving pending', id, error);
      }
      return { ...base, status: 'pending' };
    },

    // Callbacks are not trusted: the callback route re-reads the status with our token.
    verifyEvent: async () => null,
    fetchStatus: lookup,
  };
}
