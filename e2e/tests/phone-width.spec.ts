import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/app';
import { uniqueStatement } from '../fixtures/statement';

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
    '/accounts',
    '/settings',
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

test('an uploaded statement and an open edit form fit a phone', async ({ signedIn: page }) => {
  await page.goto('/import');
  await page.getByLabel('Account').selectOption({ index: 0 });
  await page.getByLabel('Statement').setInputFiles(uniqueStatement('broken-rows.csv'));
  await page.getByRole('button', { name: 'Upload and check' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: 'Discard this upload' }).click();
  await expect(page).toHaveURL(/\/import$/);

  await page.goto('/transactions');
  await page.getByRole('table').getByText('Edit').first().click();
  // Inside the screen, not at the far end of a table that has to be dragged there.
  const field = page.getByRole('table').getByLabel('Description');
  await field.scrollIntoViewIfNeeded();
  const box = (await field.boundingBox())!;
  expect(box.width).toBeGreaterThan(200);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await expectNoSidewaysScroll(page);
});
