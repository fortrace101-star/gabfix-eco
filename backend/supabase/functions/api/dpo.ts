// DPO Pay by Network adapter for Gabfix.
//
// DPO's v6 API is a single HTTP POST endpoint that accepts and returns XML.
// All credentials and merchant settings come from environment variables.
// Nothing here is hardcoded: endpoints, tokens, MNO values and limits are read
// from Deno.env at adapter construction time.

// ---- Types ----------------------------------------------------------------

export type DpoConfig = {
  env: 'sandbox' | 'live';
  apiVersion: string;
  apiBaseUrl: string;
  checkoutUrlTemplate: string;
  companyToken: string;
  serviceTypeId: string;
  countryCode: string;
  countryName: string;
  currency: string;
  publicApiUrl: string;
  pushCallbackUrl: string;
  redirectUrlTemplate: string;
  backUrlTemplate: string;
  transactionSource: string;
  ptl: number;
  ptlType: string;
  enableMtn: boolean;
  enableAirtel: boolean;
  enableVisa: boolean;
  mnoMtn: string;
  mnoAirtel: string;
  minAmount: number;
  maxAmount: number;
  pollIntervalMs: number;
  paymentTimeoutMs: number;
  requestTimeoutMs: number;
  acceptedFraudAlertCodes: string[];
};

// ---- Config ---------------------------------------------------------------

function env(name: string, fallback?: string): string {
  const value = Deno.env.get(name);
  if (value !== undefined && value !== null && value.trim() !== '') return value.trim();
  if (fallback !== undefined) return fallback;
  throw new Error(`${name} is required when PAYMENT_PROVIDER=dpo`);
}

function envBool(name: string, fallback: boolean): boolean {
  const raw = Deno.env.get(name);
  if (raw === undefined || raw === null || raw.trim() === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

function envNum(name: string, fallback: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined || raw === null || raw.trim() === '') return fallback;
  const n = Number(raw.trim());
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

export function loadDpoConfig(publicApiUrl: string): DpoConfig {
  const dpoEnv = env('DPO_ENV', 'sandbox').toLowerCase();
  if (dpoEnv !== 'sandbox' && dpoEnv !== 'live') {
    throw new Error(`DPO_ENV must be 'sandbox' or 'live', got '${dpoEnv}'`);
  }

  const config: DpoConfig = {
    env: dpoEnv as 'sandbox' | 'live',
    apiVersion: env('DPO_API_VERSION', 'v6'),
    apiBaseUrl: env('DPO_API_BASE_URL'),
    checkoutUrlTemplate: env('DPO_CHECKOUT_URL_TEMPLATE'),
    companyToken: env('DPO_COMPANY_TOKEN'),
    serviceTypeId: env('DPO_SERVICE_TYPE_ID'),
    countryCode: env('DPO_COUNTRY_CODE', 'UG'),
    countryName: env('DPO_COUNTRY_NAME', 'uganda'),
    currency: env('DPO_CURRENCY', 'UGX'),
    publicApiUrl,
    pushCallbackUrl: env('DPO_PUSH_CALLBACK_URL', `${publicApiUrl}/payments/dpo/push`),
    redirectUrlTemplate: env('DPO_REDIRECT_URL_TEMPLATE', ''),
    backUrlTemplate: env('DPO_BACK_URL_TEMPLATE', ''),
    transactionSource: env('DPO_TRANSACTION_SOURCE', 'Mobile'),
    ptl: envNum('DPO_PTL', 30),
    ptlType: env('DPO_PTL_TYPE', 'minutes'),
    enableMtn: envBool('DPO_ENABLE_MTN', true),
    enableAirtel: envBool('DPO_ENABLE_AIRTEL', true),
    enableVisa: envBool('DPO_ENABLE_VISA', true),
    mnoMtn: (Deno.env.get('DPO_MNO_MTN') ?? '').trim(),
    mnoAirtel: (Deno.env.get('DPO_MNO_AIRTEL') ?? '').trim(),
    minAmount: envNum('DPO_MIN_AMOUNT_UGX', 500),
    maxAmount: envNum('DPO_MAX_AMOUNT_UGX', 5000000),
    pollIntervalMs: envNum('DPO_POLL_INTERVAL_MS', 2000),
    paymentTimeoutMs: envNum('DPO_PAYMENT_TIMEOUT_MS', 180000),
    requestTimeoutMs: envNum('DPO_REQUEST_TIMEOUT_MS', 20000),
    acceptedFraudAlertCodes: (Deno.env.get('DPO_ACCEPTED_FRAUD_ALERT_CODES') ?? '000,001')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };

  // Validate URLs are parseable.
  try { new URL(config.apiBaseUrl); } catch { throw new Error('DPO_API_BASE_URL must be a valid URL'); }
  if (!config.checkoutUrlTemplate.includes('{token}')) {
    throw new Error('DPO_CHECKOUT_URL_TEMPLATE must contain {token}');
  }

  // Cross-check: live env must not look like sandbox.
  if (config.env === 'live' && config.apiBaseUrl.includes('sandbox')) {
    throw new Error('DPO_ENV=live but DPO_API_BASE_URL looks like a sandbox URL');
  }

  return config;
}

// ---- XML transport --------------------------------------------------------

/** Escape a value for use in XML text content or attribute. */
export function xmlEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Build an XML element. */
export function xmlElement(tag: string, content: string, attrs?: Record<string, string>): string {
  const attrStr = attrs
    ? ' ' + Object.entries(attrs).map(([k, v]) => `${k}="${xmlEscape(v)}"`).join(' ')
    : '';
  return `<${tag}${attrStr}>${content}</${tag}>`;
}

/** Minimal XML parser for DPO responses. Extracts text content of named elements. */
export function parseXml(xml: string): Record<string, string> {
  const result: Record<string, string> = {};
  // Match all elements (including nested). We flatten to top-level + direct children.
  const tagRegex = /<([A-Za-z_][A-Za-z0-9_]*)[^>]*>([^<]*)<\/\1>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(xml)) !== null) {
    const tag = match[1];
    const value = match[2].trim();
    if (!(tag in result)) {
      result[tag] = value;
    }
  }
  return result;
}

/** Parse XML with nested service elements. Returns the full parsed structure. */
export function parseXmlFull(xml: string): { root: string; fields: Record<string, string>; services: Record<string, string>[] } {
  const rootMatch = xml.match(/<([A-Za-z_][A-Za-z0-9_]*)[^>]*>/);
  const root = rootMatch ? rootMatch[1] : '';
  const fields = parseXml(xml);

  // Extract service elements if present.
  const services: Record<string, string>[] = [];
  const serviceRegex = /<Service[^>]*>([\s\S]*?)<\/Service>/gi;
  let sMatch: RegExpExecArray | null;
  while ((sMatch = serviceRegex.exec(xml)) !== null) {
    services.push(parseXml(sMatch[1]));
  }

  return { root, fields, services };
}

/** POST XML to DPO API base URL. */
export async function dpoPost(
  config: DpoConfig,
  xmlBody: string,
  timeoutMs?: number,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? config.requestTimeoutMs);
  try {
    const response = await fetch(config.apiBaseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        Accept: 'application/xml',
      },
      body: xmlBody,
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`DPO HTTP ${response.status}: ${text.slice(0, 200)}`);
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// ---- DPO request builders -------------------------------------------------

function buildCreateTokenXml(config: DpoConfig, input: {
  amount: number;
  companyRef: string;
  redirectUrl: string;
  backUrl: string;
  serviceDate: string;
  serviceDescription: string;
  customerName?: string | null;
  phone?: string | null;
  email?: string | null;
  defaultPayment?: string;
}): string {
  const serviceXml = xmlElement('Service', [
    xmlElement('ServiceType', config.serviceTypeId),
    xmlElement('ServiceDescription', xmlEscape(input.serviceDescription)),
    xmlElement('ServiceDate', xmlEscape(input.serviceDate)),
  ].join(''));

  const customerXml = [
    input.customerName ? xmlElement('CustomerName', xmlEscape(input.customerName)) : '',
    input.phone ? xmlElement('CustomerPhone', xmlEscape(input.phone)) : '',
    input.email ? xmlElement('CustomerEmail', xmlEscape(input.email)) : '',
  ].join('');

  const body = [
    xmlElement('CompanyToken', xmlEscape(config.companyToken)),
    xmlElement('Request', 'createToken'),
    xmlElement('Transaction', [
      xmlElement('PaymentAmount', String(input.amount)),
      xmlElement('PaymentCurrency', config.currency),
      xmlElement('CompanyRef', xmlEscape(input.companyRef)),
      xmlElement('CompanyRefUnique', '1'),
      xmlElement('PTL', String(config.ptl)),
      xmlElement('PTLtype', config.ptlType),
      xmlElement('TransactionSource', config.transactionSource),
      xmlElement('RedirectURL', xmlEscape(input.redirectUrl)),
      xmlElement('BackURL', xmlEscape(input.backUrl)),
      input.defaultPayment ? xmlElement('DefaultPayment', input.defaultPayment) : '',
      customerXml,
    ].join('')),
    xmlElement('Services', serviceXml),
  ].join('');

  return `<?xml version="1.0" encoding="utf-8"?><API3G>${body}</API3G>`;
}

function buildVerifyTokenXml(config: DpoConfig, transToken: string): string {
  return `<?xml version="1.0" encoding="utf-8"?><API3G>` +
    xmlElement('CompanyToken', xmlEscape(config.companyToken)) +
    xmlElement('Request', 'verifyToken') +
    xmlElement('TransactionToken', xmlEscape(transToken)) +
    `</API3G>`;
}

function buildGetMobileOptionsXml(config: DpoConfig, transToken: string): string {
  return `<?xml version="1.0" encoding="utf-8"?><API3G>` +
    xmlElement('CompanyToken', xmlEscape(config.companyToken)) +
    xmlElement('Request', 'GetMobilePaymentOptions') +
    xmlElement('TransactionToken', xmlEscape(transToken)) +
    `</API3G>`;
}

function buildChargeMobileXml(config: DpoConfig, input: {
  transToken: string;
  phone: string;
  mno: string;
  mnoCountry: string;
}): string {
  return `<?xml version="1.0" encoding="utf-8"?><API3G>` +
    xmlElement('CompanyToken', xmlEscape(config.companyToken)) +
    xmlElement('Request', 'ChargeTokenMobile') +
    xmlElement('TransactionToken', xmlEscape(input.transToken)) +
    xmlElement('PhoneNumber', xmlEscape(input.phone)) +
    xmlElement('MNO', xmlEscape(input.mno)) +
    xmlElement('MNOcountry', xmlEscape(input.mnoCountry)) +
    `</API3G>`;
}

// ---- DPO result code mapping ----------------------------------------------

export type DpoVerifyResult = {
  resultCode: string;
  resultExplanation: string;
  transToken: string;
  transRef: string;
  amount: number;
  currency: string;
  fraudAlert: string;
  redirectUrl?: string;
};

export function mapDpoResultCode(code: string): 'paid' | 'failed' | 'pending' {
  switch (code) {
    case '000': return 'paid';
    case '001': return 'pending'; // authorized but not confirmed captured
    case '002': return 'failed'; // overpaid/underpaid
    case '901': return 'failed'; // declined
    case '903': return 'failed'; // time limit passed
    case '904': return 'failed'; // cancelled
    case '900': return 'pending'; // not paid yet
    case '003':
    case '005':
    case '007': return 'pending'; // queued/pending
    default: return 'pending';
  }
}

// ---- Adapter factory ------------------------------------------------------

// We import PaymentGateway types from payment-gateway.ts. To avoid circular imports,
// we define the adapter inline and let payment-gateway.ts re-export.

export type DpoGatewayDeps = {
  config: DpoConfig;
  fetchFn?: typeof fetch;
};

export function createDpoGateway(deps: DpoGatewayDeps) {
  const { config } = deps;
  const fetchFn = deps.fetchFn ?? fetch;

  async function dpoCall(xmlBody: string): Promise<Record<string, string>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs);
    try {
      const response = await fetchFn(config.apiBaseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          Accept: 'application/xml',
        },
        body: xmlBody,
        signal: controller.signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw new Error(`DPO HTTP ${response.status}: ${text.slice(0, 200)}`);
      }
      const parsed = parseXml(text);
      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyToken(transToken: string): Promise<DpoVerifyResult> {
    const xml = buildVerifyTokenXml(config, transToken);
    const result = await dpoCall(xml);
    const resultCode = result.Result ?? result.ResultCode ?? '';
    return {
      resultCode,
      resultExplanation: result.ResultExplanation ?? result.Explanation ?? '',
      transToken: result.TransToken ?? transToken,
      transRef: result.TransRef ?? '',
      amount: Number(result.PaymentAmount ?? result.Amount ?? 0),
      currency: result.PaymentCurrency ?? result.Currency ?? config.currency,
      fraudAlert: result.FraudAlert ?? '000',
      redirectUrl: result.RedirectURL ?? result.RedirectUrl,
    };
  }

  // PaymentGateway-compatible adapter
  return {
    name: 'dpo' as const,

    supports(method: string): boolean {
      if (method === 'mtn_momo') return config.enableMtn;
      if (method === 'airtel_money') return config.enableAirtel;
      if (method === 'visa_card') return config.enableVisa;
      return false;
    },

    async createIntent(input: {
      intentId: string;
      bookingReference: string;
      amount: number;
      method: string;
      kind: 'deposit' | 'balance';
      customerName?: string | null;
      phone?: string | null;
    }) {
      // Validate amount against configured limits.
      if (input.amount < config.minAmount) {
        throw new Error(`Amount below minimum of ${config.minAmount} UGX`);
      }
      if (input.amount > config.maxAmount) {
        throw new Error(`Amount above maximum of ${config.maxAmount} UGX`);
      }

      const serviceDate = new Date().toISOString().slice(0, 10);
      const serviceDescription = `Gabfix ${input.bookingReference} ${input.kind}`.slice(0, 100);

      const defaultPayment = input.method === 'visa_card' ? 'CC' : undefined;

      const redirectUrl = config.redirectUrlTemplate
        ? config.redirectUrlTemplate.replace('{intent}', input.intentId)
        : `${config.publicApiUrl}/payments/dpo/return/${input.intentId}`;
      const backUrl = config.backUrlTemplate
        ? config.backUrlTemplate.replace('{intent}', input.intentId)
        : `${config.publicApiUrl}/payments/dpo/back/${input.intentId}`;

      const createXml = buildCreateTokenXml(config, {
        amount: input.amount,
        companyRef: input.intentId,
        redirectUrl,
        backUrl,
        serviceDate,
        serviceDescription,
        customerName: input.customerName,
        phone: input.phone,
        defaultPayment,
      });

      const createResult = await dpoCall(createXml);
      const resultCode = createResult.Result ?? createResult.ResultCode ?? '';
      if (resultCode !== '000') {
        throw new Error(`DPO createToken failed: ${createResult.ResultExplanation ?? createResult.Explanation ?? resultCode}`);
      }
      const transToken = createResult.TransToken ?? '';
      if (!transToken) {
        throw new Error('DPO createToken returned no TransToken');
      }
      const transRef = createResult.TransRef ?? '';

      // For Visa: return hosted checkout URL.
      if (input.method === 'visa_card') {
        const checkoutUrl = config.checkoutUrlTemplate.replace('{token}', encodeURIComponent(transToken));
        return {
          provider: 'dpo',
          providerReference: transToken,
          status: 'pending' as const,
          instructions: 'Complete the payment on the DPO checkout page.',
          checkoutUrl,
        };
      }

      // For mobile money: get options, charge token.
      const optionsXml = buildGetMobileOptionsXml(config, transToken);
      const optionsResult = await dpoCall(optionsXml);
      // Parse mobile options - look for MNO entries.
      // DPO returns options; we need to find the matching one for the country/method.
      const mnoCountry = config.countryName;
      let mno = input.method === 'mtn_momo' ? config.mnoMtn : config.mnoAirtel;

      // If no override, try to extract from response.
      if (!mno) {
        // The response may contain MNO entries; try to find one matching the network.
        // DPO's response format varies; we look for common patterns.
        const networkKeyword = input.method === 'mtn_momo' ? 'mtn' : 'airtel';
        // Simple extraction: look for MNO= in the response
        const mnoMatch = (optionsResult as any).MNO ?? '';
        if (mnoMatch && String(mnoMatch).toLowerCase().includes(networkKeyword)) {
          mno = String(mnoMatch);
        }
      }

      if (!mno) {
        throw new Error(`DPO did not return a mobile payment option for ${input.method}. Check DPO_MNO_${input.method === 'mtn_momo' ? 'MTN' : 'AIRTEL'} or GetMobilePaymentOptions response.`);
      }

      const phone = input.phone ?? '';
      if (!phone) {
        throw new Error('A phone number is needed to pay with DPO mobile money.');
      }

      const chargeXml = buildChargeMobileXml(config, {
        transToken,
        phone,
        mno,
        mnoCountry,
      });
      const chargeResult = await dpoCall(chargeXml);
      const chargeCode = chargeResult.Result ?? chargeResult.ResultCode ?? '';
      if (chargeCode !== '000') {
        throw new Error(`DPO ChargeTokenMobile failed: ${chargeResult.ResultExplanation ?? chargeResult.Explanation ?? chargeCode}`);
      }

      const instructions = chargeResult.Instructions ?? chargeResult.instruction ?? 'Approve the payment prompt on your phone.';
      const redirectOption = chargeResult.RedirectOption ?? '';
      const chargeRedirectUrl = chargeResult.RedirectURL ?? chargeResult.RedirectUrl;

      let checkoutUrl: string | undefined;
      if (redirectOption === '1' && chargeRedirectUrl) {
        checkoutUrl = chargeRedirectUrl;
      }

      return {
        provider: 'dpo',
        providerReference: transToken,
        status: 'pending' as const,
        instructions: String(instructions),
        checkoutUrl,
      };
    },

    async verifyEvent(_rawBody: string, _headers: Headers) {
      // DPO push callback is unsigned. Verification happens via verifyToken.
      // Return null so the generic webhook route never settles from it.
      return null;
    },

    async fetchStatus(providerReference: string) {
      const result = await verifyToken(providerReference);
      const status = mapDpoResultCode(result.resultCode);

      if (status === 'pending') return null;

      if (status === 'failed') {
        return {
          providerReference,
          status: 'failed' as const,
          amount: 0,
          reason: result.resultExplanation || 'DPO declined the payment.',
        };
      }

      // Paid: check currency and amount and fraud.
      if (result.currency !== config.currency) {
        throw new Error(`DPO collected ${result.currency}, expected ${config.currency}`);
      }
      if (result.amount <= 0) {
        throw new Error('DPO returned a zero or negative amount');
      }
      // Fraud check: only accept configured codes.
      if (!config.acceptedFraudAlertCodes.includes(result.fraudAlert)) {
        throw new Error(`DPO fraud alert ${result.fraudAlert} is not in the accepted list`);
      }

      // Note: amount matching against the intent happens in applyGatewayEvent.
      return {
        providerReference,
        status: 'paid' as const,
        amount: result.amount,
        paidAt: new Date().toISOString(),
      };
    },
  };
}
