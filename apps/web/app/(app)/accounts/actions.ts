'use server';

import { createAccountSchema, exponentOf } from '@fin/shared';
import { revalidatePath } from 'next/cache';
import { failed, refused, runAction, type ActionResult } from '../../../lib/action-result';
import { endpoints } from '../../../lib/endpoints';
import { amountMinorFromMajor, optionalText, text } from '../../../lib/form-fields';
import { authedRequest, requireUser } from '../../../lib/session';

/** Every screen that names an account or offers one to pick. */
function revalidateAffected(): void {
  for (const path of ['/accounts', '/transactions', '/import']) revalidatePath(path);
}

export async function createAccountAction(form: FormData): Promise<ActionResult> {
  // The person's own currency. Reports add every account together, so an account in another
  // one would put two currencies in one total.
  const { currency } = await requireUser();
  const typed = optionalText(form, 'openingBalance') ?? '0';
  const openingBalanceMinor = amountMinorFromMajor(typed, exponentOf(currency));
  if (openingBalanceMinor === null) {
    return failed('Write the balance as a plain number, like 1200.50, or -300 for a debt.');
  }
  const parsed = createAccountSchema.safeParse({
    name: text(form, 'name'),
    kind: text(form, 'kind'),
    currency,
    openingBalanceMinor,
  });
  if (!parsed.success) return refused(parsed.error);

  return runAction(`"${parsed.data.name}" added.`, async () => {
    await authedRequest(endpoints.accounts, null, { method: 'POST', json: parsed.data });
    revalidateAffected();
  });
}

export async function updateAccountAction(
  accountId: string,
  form: FormData,
): Promise<ActionResult> {
  // No opening balance here: left out, the API keeps the one it has.
  const parsed = createAccountSchema.safeParse({
    name: text(form, 'name'),
    kind: text(form, 'kind'),
  });
  if (!parsed.success) return refused(parsed.error);

  return runAction('Account saved.', async () => {
    await authedRequest(endpoints.account(accountId), null, { method: 'PUT', json: parsed.data });
    revalidateAffected();
  });
}

export async function archiveAccountAction(
  accountId: string,
  archive: boolean,
): Promise<ActionResult> {
  return runAction(archive ? 'Account archived.' : 'Account open again.', async () => {
    const path = archive
      ? endpoints.accountArchive(accountId)
      : endpoints.accountRestore(accountId);
    await authedRequest(path, null, { method: 'POST' });
    revalidateAffected();
  });
}

export async function deleteAccountAction(accountId: string): Promise<ActionResult> {
  return runAction('Account deleted.', async () => {
    await authedRequest(endpoints.account(accountId), null, { method: 'DELETE' });
    revalidateAffected();
  });
}
