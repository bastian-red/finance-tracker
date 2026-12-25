/**
 * Who decided a category survives an edit that does not change it.
 *
 * The edit form sends every field it shows, so the category arrives with a
 * change of notes too.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { boot, dropUser, makeUser, type Harness, type ScratchUser } from './harness';

let harness: Harness;
let user: ScratchUser;
let id: string;
let byRule: { categoryId: string | null; categorySource: string; ruleId: string | null };

const stored = () =>
  harness.prisma.transaction.findUniqueOrThrow({
    where: { id },
    select: { categoryId: true, categorySource: true, ruleId: true },
  });

const patch = (body: object) =>
  harness.http.patch(`/transactions/${id}`).set('Authorization', user.token).send(body).expect(200);

beforeAll(async () => {
  harness = await boot();
  user = await makeUser(harness, 'category-source');
});

afterAll(async () => {
  await dropUser(harness, user);
  await harness.close();
});

beforeEach(async () => {
  const created = await harness.http
    .post('/transactions')
    .set('Authorization', user.token)
    .send({
      accountId: user.accountId,
      bookedOn: '2026-05-04',
      amountMinor: -2000,
      description: 'MERCADONA VALENCIA',
    })
    .expect(201);
  id = (created.body as { id: string }).id;
  byRule = await stored();
  expect(byRule).toMatchObject({ categorySource: 'rule', ruleId: expect.any(String) });
});

describe('editing a transaction that a rule categorised', () => {
  it('keeps the rule when the same category is sent back', async () => {
    await patch({ categoryId: byRule.categoryId, notes: 'Shared with a friend' });
    expect(await stored()).toEqual(byRule);
  });

  it('marks a different category as chosen by hand, and keeps it so', async () => {
    const [other] = [...user.categories.values()].filter((value) => value !== byRule.categoryId);
    const byHand = { categoryId: other, categorySource: 'manual', ruleId: null };

    await patch({ categoryId: other });
    expect(await stored()).toEqual(byHand);

    await patch({ categoryId: other, notes: 'Shared with a friend' });
    expect(await stored()).toEqual(byHand);
  });

  it('takes the category off when it is cleared', async () => {
    await patch({ categoryId: null });
    expect(await stored()).toEqual({ categoryId: null, categorySource: 'none', ruleId: null });
  });
});
