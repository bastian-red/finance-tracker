'use server';

import { updateProfileSchema } from '@fin/shared';
import { revalidatePath } from 'next/cache';
import { refreshSession } from '../../../auth';
import { refused, runAction, type ActionResult } from '../../../lib/action-result';
import { endpoints } from '../../../lib/endpoints';
import { text } from '../../../lib/form-fields';
import { authedRequest } from '../../../lib/session';

export async function saveSettingsAction(form: FormData): Promise<ActionResult> {
  const parsed = updateProfileSchema.safeParse({
    name: text(form, 'name'),
    locale: text(form, 'locale'),
    timeZone: text(form, 'timeZone'),
  });
  if (!parsed.success) return refused(parsed.error);

  return runAction('Settings saved.', async () => {
    await authedRequest(endpoints.me, null, { method: 'PUT', json: parsed.data });
    // The session carries the profile, and every page formats from the session.
    await refreshSession({});
    revalidatePath('/', 'layout');
  });
}
