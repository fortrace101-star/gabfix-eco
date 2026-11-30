import { expect, test } from '@playwright/test';

test('serves the privacy policy with a working contents sidebar', async ({ page }) => {
  await page.goto('/privacy-policy');

  await expect(page).toHaveTitle('Privacy Policy · Gabfix Home Solutions');
  await expect(page.locator('h1')).toHaveText('Privacy Policy');
  await expect(page.locator('.pp-toc')).toBeVisible();
  await expect(page.locator('#root .pp-section h2').first()).toHaveText(/^1\. Who we are$/);

  await page.locator('.pp-toc .pp-toc-list a', { hasText: 'How we protect your information' }).click();
  await expect(page.locator('.pp-toc .pp-toc-list a[aria-current="true"]')).toHaveText(
    'How we protect your information',
  );
});

test('stacks the contents above the article on a phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/privacy-policy');

  await expect(page.locator('.pp-toc')).toBeHidden();
  await expect(page.locator('.pp-toc-mobile')).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
