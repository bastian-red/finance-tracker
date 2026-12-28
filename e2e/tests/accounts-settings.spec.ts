import type { Page } from '@playwright/test';
import { expect, notice, test } from '../fixtures/app';

/** Its own person: the demo account's format is what other specs read. */
async function signUp(page: Page): Promise<void> {
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Ana Prueba');
  await page
    .getByLabel('Email')
    .fill(`accounts-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`);
  await page.getByLabel('Password').fill('a-long-enough-password');
  await page.getByRole('button', { name: /create|sign up/i }).click();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
}

test('a second account can be used, archived and opened again', async ({ page }) => {
  await signUp(page);
  await page.goto('/accounts');
  await page.locator('#new-account-name').fill('Holiday fund');
  await page.getByLabel(/Balance to start from/).fill('a lot');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(notice(page)).toContainText('Write the balance as a plain number');
  await expect(page.locator('#new-account-name')).toHaveValue('Holiday fund');
  await page.getByLabel(/Balance to start from/).fill('1200.50');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(notice(page)).toHaveText('"Holiday fund" added.');
  const row = page
    .getByRole('listitem')
    .filter({ hasText: 'Its rows' })
    .filter({
      has: page.getByRole('heading', { name: 'Holiday fund' }),
    });
  await expect(row).toContainText('1200,50');

  await page.goto('/transactions');
  const picker = page.locator('select[name="accountId"][required]');
  await expect(picker.getByRole('option', { name: /Holiday fund/ })).toHaveCount(1);

  await page.goto('/accounts');
  await row.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByRole('heading', { name: 'Archived' })).toBeVisible();
  await page.goto('/transactions');
  await expect(picker.getByRole('option')).toHaveCount(1);
  await expect(picker.getByRole('option', { name: /Holiday fund/ })).toHaveCount(0);

  await page.goto('/accounts');
  await row.getByRole('button', { name: 'Open again' }).click();
  await expect(page.getByRole('heading', { name: 'Archived' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Delete' }).click();
  await row.getByRole('button', { name: 'Yes, delete Holiday fund' }).click();
  await expect(page.getByRole('heading', { name: 'Holiday fund' })).toHaveCount(0);
});

test('changing the format changes every page, without signing in again', async ({ page }) => {
  await signUp(page);
  await page.goto('/accounts');
  await page.locator('#new-account-name').fill('Vault');
  await page.getByLabel(/Balance to start from/).fill('12345.60');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByText(/12\.345,60/)).toBeVisible();

  await page.getByRole('link', { name: /Settings for/ }).click();
  await page.getByLabel('Write amounts and dates as in').selectOption('en-US');
  await expect(page.getByTestId('preview')).toContainText('1,234.56');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(notice(page)).toHaveText('Settings saved.');

  await page.goto('/accounts');
  await expect(page.getByText(/12,345\.60/)).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByLabel('Write amounts and dates as in')).toHaveValue('en-US');
});
