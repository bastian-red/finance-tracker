/**
 * Proves: a duplicate is recognised by the name of the constraint it broke.
 *
 * Three features branch on that name, and all three look healthy without it. The
 * second upload of a file answers a bare 409 instead of resuming the preview, a
 * budget that has already alerted this month stops every budget after it from
 * alerting, and the reader is told "something" conflicts instead of what.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AlertsService } from '../src/alerts/alerts.service';
import { boot, dropUser, makeUser, type Harness, type ScratchUser } from './harness';

let harness: Harness;
let user: ScratchUser;

const post = (path: string, body: object) =>
  harness.http.post(path).set('Authorization', user.token).send(body);

beforeAll(async () => {
  harness = await boot();
  user = await makeUser(harness, 'named-conflicts');
});

afterAll(async () => {
  await dropUser(harness, user);
  await harness.close();
});

describe('a duplicate', () => {
  it('resumes the import when the same uncommitted file is uploaded again', async () => {
    const file = Buffer.from('Fecha;Concepto;Importe\n01/02/2026;Compra repetida;-1,50\n');
    const upload = () =>
      harness.http
        .post('/imports')
        .set('Authorization', user.token)
        .field('accountId', user.accountId)
        .attach('file', file, 'again.csv')
        .expect(201);

    const first = await upload();
    const second = await upload();
    expect((second.body as { importId: string }).importId).toBe(
      (first.body as { importId: string }).importId,
    );
  });

  it('does not stop the next budget from raising its own alert', async () => {
    const month = harness.app.get(AlertsService).monthFor(user.timeZone);
    const [first, second] = ['Groceries', 'Transport'].map((name) => user.categories.get(name)!);

    for (const categoryId of [first, second]) {
      await post('/budgets', { categoryId, limitMinor: 10_000, effectiveFrom: month }).expect(201);
    }
    // The first budget is the fuller one, so it is evaluated first both times.
    for (const [categoryId, amountMinor] of [
      [first, -90_000],
      [second, -20_000],
    ]) {
      await post('/transactions', {
        accountId: user.accountId,
        categoryId,
        amountMinor,
        bookedOn: `${month}-01`,
        description: 'Over the limit',
      }).expect(201);
    }

    const alerts = await harness.prisma.alert.findMany({
      where: { userId: user.id, level: 'exceeded' },
      select: { budget: { select: { categoryId: true } } },
    });
    expect(alerts.map((alert) => alert.budget.categoryId).sort()).toEqual([first, second].sort());
  });

  it('says which name is taken', async () => {
    const category = await post('/categories', { name: 'Groceries', kind: 'expense' }).expect(409);
    expect(category.body).toMatchObject({ message: 'A category with that name already exists.' });
  });
});
