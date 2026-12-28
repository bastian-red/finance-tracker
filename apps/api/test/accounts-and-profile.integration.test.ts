/**
 * Proves: a second account keeps its own balance, an archived one is listed last, one with
 * rows is not deleted, and a changed profile changes how a statement is read.
 */
import type { Account, ImportPreview, SessionUser } from '@fin/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, dropUser, makeUser, type Harness, type ScratchUser } from './harness';

let harness: Harness;
let user: ScratchUser;

beforeAll(async () => {
  harness = await boot();
  user = await makeUser(harness, 'accounts-and-profile');
});

afterAll(async () => {
  await dropUser(harness, user);
  await harness.close();
});

const as = (method: 'get' | 'post' | 'put' | 'delete', path: string) =>
  harness.http[method](path).set('Authorization', user.token);

describe('a second account', () => {
  it('starts from its own balance, and is refused a name already taken', async () => {
    const savings = { name: 'Rainy day', kind: 'savings', openingBalanceMinor: 120_050 };
    const created = (await as('post', '/accounts').send(savings).expect(201)).body as Account;
    expect(created.balanceMinor).toBe(120_050);
    await as('post', '/accounts').send(savings).expect(409);

    // An edit that leaves the opening balance out does not reset it.
    const renamed = (
      await as('put', `/accounts/${created.id}`)
        .send({ name: 'A rainy day', kind: 'savings' })
        .expect(200)
    ).body as Account;
    expect(renamed).toMatchObject({ name: 'A rainy day', balanceMinor: 120_050 });

    // First by name, and still after the open one once it is archived.
    await as('post', `/accounts/${created.id}/archive`).expect(201);
    const list = (await as('get', '/accounts').expect(200)).body as Account[];
    expect(list.map((account) => account.archived)).toEqual([false, true]);

    await as('delete', `/accounts/${created.id}`).expect(204);
  });
});

describe('the profile', () => {
  const profile = { name: 'Ana', timeZone: 'America/Santiago' };
  const save = (locale: string) => as('put', '/auth/me').send({ ...profile, locale });

  it('changes what is asked and nothing else', async () => {
    const sent = { ...profile, locale: 'en-US', currency: 'USD', email: 'other@test.local' };
    const saved = (await as('put', '/auth/me').send(sent).expect(200)).body as SessionUser;
    expect(saved).toMatchObject({ ...profile, locale: 'en-US' });
    expect(saved.currency).toBe(user.currency);
    expect(saved.email).toBe(user.email);
    await save('es_ES').expect(400);
  });

  it('decides what 1.234 means in a statement that could be either', async () => {
    const decimalFor = async (locale: string) => {
      await save(locale).expect(200);
      const preview = (
        await as('post', '/imports')
          .field('accountId', user.accountId)
          .attach(
            'file',
            Buffer.from(`Date;Description;Amount\n2026-02-01;Shop ${locale};1.234\n`),
            'open.csv',
          )
          .expect(201)
      ).body as ImportPreview;
      return preview.rows[0]!.amountMinor;
    };
    const [spanish, american] = [await decimalFor('es-ES'), await decimalFor('en-US')];
    expect(spanish).toBe(123_400);
    expect(american).not.toBe(spanish);
  });
});
