import { expect, test } from '../fixtures/app';

test('sign-up refuses a name nobody can see, next to the field', async ({ page }) => {
  await page.goto('/signup');
  const name = page.getByLabel('Name');
  await page.getByLabel('Email').fill('blank-name@example.com');
  await page.getByLabel('Password').fill('long-enough-password');

  for (const blank of ['   ', '\u200b', '\u3164']) {
    await name.fill(blank);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(name).toHaveAccessibleDescription(/Cannot be blank/);
    await expect(name).toBeFocused();
    await page.getByLabel('Email').focus();
  }

  // Every field at once, and what was typed is still there.
  await page.getByLabel('Email').fill('not an email');
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel('Email')).toHaveAccessibleDescription(/valid email/);
  await expect(page.getByLabel('Password')).toHaveAccessibleDescription(/at least 10 characters/);
  await expect(page.getByLabel('Email')).toHaveValue('not an email');
  await expect(page).toHaveURL(/\/signup$/);
});

test('an address that leads nowhere offers the way back', async ({ signedIn: page }) => {
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: 'There is no page here' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to the dashboard' }).click();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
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
