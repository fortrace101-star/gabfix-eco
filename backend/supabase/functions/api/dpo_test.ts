import { assertEquals, assertThrows } from 'jsr:@std/assert';
import {
  loadDpoConfig,
  mapDpoResultCode,
  parseXml,
  xmlElement,
  xmlEscape,
} from './dpo.ts';

Deno.test('xmlEscape escapes special characters', () => {
  assertEquals(xmlEscape('a&b<c>d"e\'f'), 'a&amp;b&lt;c&gt;d&quot;e&apos;f');
  assertEquals(xmlEscape('plain'), 'plain');
  assertEquals(xmlEscape(null), '');
});

Deno.test('xmlElement builds an element', () => {
  assertEquals(xmlElement('Tag', 'value'), '<Tag>value</Tag>');
  assertEquals(
    xmlElement('Tag', 'v', { a: '1', b: '2' }),
    '<Tag a="1" b="2">v</Tag>',
  );
});

Deno.test('parseXml extracts top-level values', () => {
  const xml = `<?xml version="1.0"?><API3G><Result>000</Result><ResultExplanation>OK</ResultExplanation><TransToken>ABC123</TransToken></API3G>`;
  const parsed = parseXml(xml);
  assertEquals(parsed.Result, '000');
  assertEquals(parsed.ResultExplanation, 'OK');
  assertEquals(parsed.TransToken, 'ABC123');
});

Deno.test('mapDpoResultCode maps codes', () => {
  assertEquals(mapDpoResultCode('000'), 'paid');
  assertEquals(mapDpoResultCode('001'), 'pending');
  assertEquals(mapDpoResultCode('900'), 'pending');
  assertEquals(mapDpoResultCode('003'), 'pending');
  assertEquals(mapDpoResultCode('005'), 'pending');
  assertEquals(mapDpoResultCode('007'), 'pending');
  assertEquals(mapDpoResultCode('901'), 'failed');
  assertEquals(mapDpoResultCode('903'), 'failed');
  assertEquals(mapDpoResultCode('904'), 'failed');
  assertEquals(mapDpoResultCode('002'), 'failed');
  assertEquals(mapDpoResultCode('999'), 'pending');
});

Deno.test('loadDpoConfig fails closed when required values missing', () => {
  // Ensure required vars are absent.
  const keys = ['DPO_API_BASE_URL', 'DPO_CHECKOUT_URL_TEMPLATE', 'DPO_COMPANY_TOKEN', 'DPO_SERVICE_TYPE_ID'];
  const saved = new Map<string, string | undefined>();
  for (const k of keys) { saved.set(k, Deno.env.get(k)); Deno.env.delete(k); }
  try {
    assertThrows(
      () => loadDpoConfig('https://example.com/functions/v1/api'),
      Error,
      'DPO_API_BASE_URL',
    );
  } finally {
    for (const [k, v] of saved.entries()) { if (v !== undefined) Deno.env.set(k, v); }
  }
});

Deno.test('loadDpoConfig rejects live env with sandbox URL', () => {
  const saved = new Map<string, string | undefined>();
  const vars: Record<string, string> = {
    DPO_ENV: 'live',
    DPO_API_BASE_URL: 'https://sandbox.example.com/api',
    DPO_CHECKOUT_URL_TEMPLATE: 'https://sandbox.example.com/pay?ID={token}',
    DPO_COMPANY_TOKEN: 'tok',
    DPO_SERVICE_TYPE_ID: 'sid',
  };
  for (const k of Object.keys(vars)) { saved.set(k, Deno.env.get(k)); Deno.env.set(k, vars[k]); }
  try {
    assertThrows(
      () => loadDpoConfig('https://example.com/functions/v1/api'),
      Error,
      'sandbox',
    );
  } finally {
    for (const [k, v] of saved.entries()) {
      if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v);
    }
  }
});

Deno.test('loadDpoConfig loads valid sandbox config', () => {
  const saved = new Map<string, string | undefined>();
  const vars: Record<string, string> = {
    DPO_ENV: 'sandbox',
    DPO_API_BASE_URL: 'https://secure.3gdirectpay.com/API/v6/',
    DPO_CHECKOUT_URL_TEMPLATE: 'https://secure.3gdirectpay.com/payv2.php?ID={token}',
    DPO_COMPANY_TOKEN: 'company-token',
    DPO_SERVICE_TYPE_ID: 'service-type',
  };
  for (const k of Object.keys(vars)) { saved.set(k, Deno.env.get(k)); Deno.env.set(k, vars[k]); }
  try {
    const cfg = loadDpoConfig('https://example.com/functions/v1/api');
    assertEquals(cfg.env, 'sandbox');
    assertEquals(cfg.companyToken, 'company-token');
    assertEquals(cfg.serviceTypeId, 'service-type');
    assertEquals(cfg.currency, 'UGX');
    assertEquals(cfg.enableMtn, true);
  } finally {
    for (const [k, v] of saved.entries()) {
      if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v);
    }
  }
});
