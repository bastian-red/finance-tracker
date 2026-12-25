import { expect, notice, test } from '../fixtures/app';

test('a form answers a blank name in plain words', async ({ page }) => {
  await page.goto('/signup');
  // Spaces satisfy the browser's own "required", so this reaches the schema.
  await page.getByLabel('Name').fill('   ');
  await page.getByLabel('Email').fill('blank-name@example.com');
  await page.getByLabel('Password').fill('long-enough-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(notice(page)).toHaveText('name: Cannot be empty');
});

test('a date that does not exist in a link is ignored, not an error page', async ({
  signedIn: page,
}) => {
  for (const path of [
    '/budgets?month=2027-13',
    '/reports?month=2027-13',
    '/transactions?from=2026-02-31',
    '/transactions?search=a%00b',
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.getByRole('navigation', { name: 'Primary' }), path).toBeVisible();
  }
});
