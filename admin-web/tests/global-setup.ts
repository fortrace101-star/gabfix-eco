import { existsSync, mkdirSync, statSync } from 'node:fs';
import { chromium } from '@playwright/test';

const ADMIN_EMAIL = 'admin@gabfix.ug';
const ADMIN_PASSWORD = 'gabfix2026';
const STATE = '.auth/admin.json';

/**
 * One sign-in per run. The staff API throttles password attempts to eight per email
 * every fifteen minutes, so a suite that signs in on every test blocks itself; every
 * test starts from this saved session instead.
 */
export default async function globalSetup(): Promise<void> {
  mkdirSync('.auth', { recursive: true });

  // Re-running the suite within the session's lifetime must not spend another of the
  // eight sign-ins the staff API allows, so a recent saved session is reused.
  if (existsSync(STATE) && Date.now() - statSync(STATE).mtimeMs < 10 * 60_000) return;

  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const page = await context.newPage();

  await page.goto('/');
  await page.locator('#admin-email').waitFor({ state: 'visible', timeout: 20_000 });
  await page.locator('#admin-email').fill(ADMIN_EMAIL);
  await page.locator('#admin-password').fill(ADMIN_PASSWORD);
  await page.locator('form button[type="submit"]').click();

  const otp = page.locator('#admin-otp');
  await otp.waitFor({ state: 'visible', timeout: 20_000 });
  const code = (await page.locator('[data-testid="debug-otp"]').innerText()).match(/\d{6}/)?.[0];
  if (!code) throw new Error('The local stack did not echo an OTP — is echo mode on?');
  await otp.fill(code);
  await page.locator('form button[type="submit"]').click();

  await page.locator('.sidebar').waitFor({ state: 'visible', timeout: 20_000 });
  await context.storageState({ path: STATE });
  await browser.close();
}
