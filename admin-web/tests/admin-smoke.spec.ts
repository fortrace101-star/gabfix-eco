import { expect, test, type Page } from '@playwright/test';

const ADMIN_EMAIL = 'admin@gabfix.ug';
const ADMIN_PASSWORD = 'gabfix2026';
const SUPPORT_EMAIL = 'desk@gabfix.ug';

/** The local stack echoes the one-time code into the page under this test id. */
const DEBUG_OTP = '[data-testid="debug-otp"]';

/**
 * Signs in through the real form: password first, then the six-digit code the
 * server sends. The seed users and their `gabfix2026` password come from the
 * local Supabase seed; the code is read back from the echo panel.
 */
async function signIn(page: Page, email = ADMIN_EMAIL, password = ADMIN_PASSWORD): Promise<void> {
  await page.goto('/');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await page.locator('.sidebar').isVisible()) return;
    const emailField = page.locator('#admin-email');
    if (!(await emailField.isVisible())) {
      // The auth-restore screen can win the first paint; reload into the form.
      await page.reload();
      await emailField.waitFor({ state: 'visible', timeout: 15_000 });
    }
    await emailField.fill(email);
    await page.locator('#admin-password').fill(password);
    await page.locator('form button[type="submit"]').click();

    const otp = page.locator('#admin-otp');
    await otp.waitFor({ state: 'visible', timeout: 15_000 });
    const code = (await page.locator(DEBUG_OTP).innerText()).match(/\d{6}/)?.[0];
    if (!code) throw new Error('The local stack did not echo an OTP — is echo mode on?');
    await otp.fill(code);
    await page.locator('form button[type="submit"]').click();
    await page.locator('.sidebar').waitFor({ state: 'visible', timeout: 20_000 });
    return;
  }

  throw new Error('Could not reach the admin shell');
}

/** Signs in as someone whose role cannot open the owner-only screens. */
async function signInAsSupport(page: Page): Promise<void> {
  await signIn(page, SUPPORT_EMAIL, ADMIN_PASSWORD);
}

const pages = [
  { id: 'bookings', title: 'Bookings' },
  { id: 'payments', title: 'Payments' },
  { id: 'cash', title: 'Cash collections' },
  { id: 'customers', title: 'Customers' },
  { id: 'costs', title: 'Job costs' },
  { id: 'catalogue', title: 'Service catalogue' },
];

test('signs in and lands on the overview', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('#main-content h1')).toHaveText(/Good (morning|afternoon|evening)/);
  await expect(page.locator('.sidebar')).toBeVisible();
});

test('the overview reads top to bottom: KPIs, 65/35 charts, live table, three queues', async ({
  page,
}) => {
  await signIn(page);
  await expect(page.locator('.kpis > *')).toHaveCount(4);

  const layout = await page.evaluate(() => {
    const box = (element: Element) => element.getBoundingClientRect();
    const chart = document.querySelector('.chart-grid')!;
    const chartCards = [...chart.children].map((element) => box(element).width);
    const live = [...document.querySelectorAll('.page > .section-card')].find((element) =>
      element.textContent?.includes('Live bookings'),
    )!;
    const queues = document.querySelector('.overview-queues')!;

    return {
      pageWidth: box(document.querySelector('.page')!).width,
      chartTop: box(chart).top,
      chartShare: chartCards[0] / (chartCards[0] + chartCards[1]),
      liveTop: box(live).top,
      liveWidth: box(live).width,
      queueTop: box(queues).top,
      queueWidth: box(queues).width,
      queueCards: [...queues.children].map((element) => Math.round(box(element).width)),
    };
  });

  // Charts split 65/35, then the live table, then the queues, all full width.
  expect(layout.chartShare).toBeGreaterThan(0.63);
  expect(layout.chartShare).toBeLessThan(0.67);
  expect(layout.liveTop).toBeGreaterThan(layout.chartTop);
  expect(layout.queueTop).toBeGreaterThan(layout.liveTop);
  expect(Math.abs(layout.liveWidth - layout.pageWidth)).toBeLessThan(2);
  expect(Math.abs(layout.queueWidth - layout.pageWidth)).toBeLessThan(2);
  expect(new Set(layout.queueCards).size).toBe(1);
});

test('the side nav routes between sections', async ({ page }) => {
  await signIn(page);
  await page.locator('.sidebar').getByRole('button', { name: 'Bookings' }).click();
  await expect(page).toHaveURL(/#\/bookings$/);
  await expect(page.locator('#main-content h1')).toHaveText('Bookings');
});

test('every table scroll region is named and keyboard reachable', async ({ page }) => {
  await signIn(page);

  for (const target of pages) {
    await page.evaluate((id) => {
      window.location.hash = `#/${id}`;
    }, target.id);
    await expect(page.locator('#main-content h1')).toContainText(target.title.split(' ')[0]);

    const scrollers = page.locator('.table-scroll');
    for (let index = 0; index < (await scrollers.count()); index += 1) {
      const scroller = scrollers.nth(index);
      await expect(scroller).toHaveAttribute('role', 'region');
      await expect(scroller).toHaveAttribute('tabindex', '0');
      expect((await scroller.getAttribute('aria-label'))?.trim()).toBeTruthy();
    }
  }
});

test('tables fit their card at the 1440 design width', async ({ page }) => {
  await signIn(page);

  for (const target of pages) {
    await page.evaluate((id) => {
      window.location.hash = `#/${id}`;
    }, target.id);
    await page.locator('.table-scroll').first().waitFor();

    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.table-scroll')]
        .map((el) => el.scrollWidth - el.clientWidth)
        .filter((gap) => gap > 1),
    );
    expect(overflow, `${target.id} has a clipped table`).toEqual([]);
  }
});

test('the skip link moves focus to the page without changing the route', async ({ page }) => {
  await signIn(page);
  // A fresh navigation puts focus on the document, which is where a keyboard
  // user starts; Tab then has to reach the skip link before anything else.
  await page.goto('/#/bookings');
  await expect(page.locator('#main-content h1')).toHaveText('Bookings');

  await page.keyboard.press('Tab');
  const skip = page.locator('.skip-link');
  await expect(skip).toBeFocused();
  await skip.press('Enter');

  await expect(page.locator('#main-content')).toBeFocused();
  await expect(page).toHaveURL(/#\/bookings$/);
});

test('the owner sees the team page and the codes that let people in', async ({ page }) => {
  await signIn(page);

  await page.locator('.sidebar').getByRole('button', { name: 'Team' }).click();
  await expect(page).toHaveURL(/#\/team$/);
  await expect(page.locator('#main-content h1')).toHaveText('Team access');

  // Seeded staff, loaded through /staff/members with the owner's session.
  await expect(page.locator('tbody tr').filter({ hasText: 'Sarah Manager' })).toBeVisible({
    timeout: 15_000,
  });
  // Phones stay masked in the console.
  await expect(page.getByText('0700 ••• 0002')).toBeVisible();
  // A code can be issued and the plain value is shown once, in the reveal dialog.
  await page.getByRole('button', { name: 'Issue code' }).click();
  const revealed = page.locator('.code-reveal');
  await expect(revealed).toBeVisible({ timeout: 15_000 });
  await expect(revealed).toHaveText(/[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(revealed).toBeHidden();
});

test('a non-owner never sees the team link', async ({ page }) => {
  await signInAsSupport(page);

  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.sidebar').getByRole('button', { name: 'Team' })).toHaveCount(0);

  // Typing the route by hand falls back to the restricted card rather than the page.
  await page.evaluate(() => {
    window.location.hash = '#/team';
  });
  await expect(page.getByText('Team access is owner-only')).toBeVisible();
});

test('creates a promo and toggles it off and on the app carousel', async ({ page }) => {
  const code = `E2E${Date.now().toString(36).toUpperCase()}`;
  let apiKey = '';
  page.on('request', (request) => {
    if (request.url().includes('/rest/v1/')) {
      apiKey = request.headers()['apikey'] ?? apiKey;
    }
  });

  await signIn(page);
  await page.evaluate(() => {
    window.location.hash = '#/promos';
  });
  await expect(page.locator('#main-content h1')).toHaveText('Promos');

  await page.getByRole('button', { name: 'New promo' }).first().click();
  const field = (label: string) =>
    page.locator('label.field').filter({ hasText: label }).locator('input, select').first();
  await field('Customer title').fill('E2E carousel promo');
  await field('Caption').fill('Created by the admin smoke test');
  await field('Promo code').fill(code);
  await page.getByRole('radio', { name: 'Specific services' }).check();
  await page.getByRole('checkbox', { name: 'Carpet cleaning', exact: true }).check();
  await page.getByRole('button', { name: 'Create promo' }).click();

  const row = page.locator('tbody tr').filter({ hasText: code });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.getByText('Carpet cleaning')).toBeVisible();
  await expect(row.getByRole('switch', { name: `Hide ${code} from the app carousel` })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  await row.getByRole('switch', { name: `Hide ${code} from the app carousel` }).click();
  await expect(row.getByRole('switch', { name: `Show ${code} in the app carousel` })).toHaveAttribute(
    'aria-checked',
    'false',
  );

  await row.getByRole('switch', { name: `Show ${code} in the app carousel` }).click();
  await expect(row.getByRole('switch', { name: `Hide ${code} from the app carousel` })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  const token = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((entry) => entry.includes('auth-token'));
    if (!key) return '';
    const raw = localStorage.getItem(key);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { access_token?: string };
    return parsed.access_token ?? '';
  });
  if (apiKey && token) {
    const cleaned = await page.request.delete(
      `http://localhost:54321/rest/v1/promo_codes?code=eq.${encodeURIComponent(code)}`,
      { headers: { apikey: apiKey, Authorization: `Bearer ${token}` } },
    );
    expect(cleaned.ok()).toBeTruthy();
  }
});
