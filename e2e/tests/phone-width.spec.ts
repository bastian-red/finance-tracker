import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/app';

/**
 * No page may be wider than a phone. Wide content scrolls inside its own box.
 *
 * That box has to be `position: relative`: screen-reader-only text is absolutely
 * positioned, and without a positioned ancestor it escapes the box and widens the
 * whole page, although nothing visible is out of place.
 */
test.use({ viewport: { width: 390, height: 844 } });

async function expectNoSidewaysScroll(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, `${page.url()} is wider than the screen`).toBeLessThanOrEqual(390);
}

test('every signed-in page fits a phone', async ({ signedIn: page }) => {
  // The two widest tables, with rows in them: an empty one is never too wide.
  for (const path of ['/transactions', '/alerts']) {
    await page.goto(path);
    await expect(page.getByRole('table').first()).toBeVisible();
    await expectNoSidewaysScroll(page);
  }

  for (const path of [
    '/dashboard',
    '/budgets',
    '/reports',
    '/categories',
    '/rules',
    '/import',
    '/status',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page);
  }
});
