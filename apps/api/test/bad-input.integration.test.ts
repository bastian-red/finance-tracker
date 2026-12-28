/**
 * Input that looks fine and that Postgres, or the calendar, refuses. All of it
 * used to answer 500.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, dropUser, makeUser, type Harness, type ScratchUser } from './harness';

const NUL_MESSAGE = 'Text cannot contain a NUL character';

let harness: Harness;
let user: ScratchUser;
let transactionId: string;

const send = (method: 'get' | 'post' | 'put' | 'patch', path: string, body?: object) =>
  harness.http[method](path).set('Authorization', user.token).send(body);

const upload = (csv: string, filename = 'statement.csv', accountId = user.accountId) =>
  harness.http
    .post('/imports')
    .set('Authorization', user.token)
    .field('accountId', accountId)
    .attach('file', Buffer.from(csv), filename);

const fieldsOf = (body: unknown): string[] =>
  (body as { errors: { path: string }[] }).errors.map((issue) => issue.path);

const transaction = () => ({
  accountId: user.accountId,
  bookedOn: '2028-02-29',
  amountMinor: -100,
  description: 'Leap day coffee',
});

beforeAll(async () => {
  harness = await boot();
  user = await makeUser(harness, 'bad-input');
  const created = await send('post', '/transactions', transaction()).expect(201);
  expect(created.body).toMatchObject({ bookedOn: '2028-02-29' });
  transactionId = (created.body as { id: string }).id;
});

afterAll(async () => {
  await dropUser(harness, user);
  await harness.close();
});

describe('a date that does not exist', () => {
  it.each(['2026-02-31', '2026-13-45'])('%s answers 400 and names the field', async (value) => {
    const created = await send('post', '/transactions', { ...transaction(), bookedOn: value });
    expect([created.status, fieldsOf(created.body)]).toEqual([400, ['bookedOn']]);

    const updated = await send('patch', `/transactions/${transactionId}`, { bookedOn: value });
    expect([updated.status, fieldsOf(updated.body)]).toEqual([400, ['bookedOn']]);

    const listed = await send('get', `/transactions?from=${value}&to=${value}`);
    expect([listed.status, fieldsOf(listed.body)]).toEqual([400, ['from', 'to']]);
  });

  it.each(['2027-13', '0000-05', '0026-05'])(
    'month %s answers 400 and names the field',
    async (value) => {
      const budget = {
        categoryId: user.categories.get('Groceries'),
        limitMinor: 100,
        effectiveFrom: value,
        effectiveTo: value,
      };
      const created = await send('post', '/budgets', budget);
      expect([created.status, fieldsOf(created.body)]).toEqual([
        400,
        ['effectiveFrom', 'effectiveTo'],
      ]);

      for (const path of ['/budgets/status', '/reports/monthly']) {
        const read = await send('get', `${path}?month=${value}`);
        expect([path, read.status, fieldsOf(read.body)]).toEqual([path, 400, ['month']]);
      }
    },
  );

  it('is one bad row in a statement, not a failed upload', async () => {
    const { body } = await upload(
      'Fecha;Concepto;Importe\n31/02/2026;No existe;-1,50\n28/02/2026;Existe;-2,50\n',
    ).expect(201);
    expect(body).toMatchObject({ counts: { total: 2, new: 1, error: 1 } });
  });
});

describe('the edges of the calendar', () => {
  it('reads the first month it takes and the last there is', async () => {
    const groceries = user.categories.get('Groceries');
    await send('post', '/budgets', {
      categoryId: groceries,
      limitMinor: 100,
      effectiveFrom: '9999-01',
      effectiveTo: '9999-12',
    }).expect(201);
    await send('get', '/reports/monthly?month=9999-12').expect(200);
    await send('get', '/budgets/status?month=9999-12').expect(200);
    await send('get', '/budgets/status?month=1900-01').expect(200);
    await send('get', '/reports/monthly?month=1900-01&trailing=36').expect(200);
    await send('get', '/transactions?from=1900-01-01&to=9999-12-31').expect(200);
  });

  it('imports a statement dated on the last day there is', async () => {
    await upload('Fecha;Concepto;Importe\n31/12/9999;Fin;-1,50\n').expect(201);
  });
});

describe('a name nobody could see', () => {
  it('answers 400 and names the field', async () => {
    for (const blank of ['   ', '\u00a0', '\u200b', '\u3164']) {
      const signup = {
        email: 'blank@integration.local',
        password: 'long-enough-password',
        name: blank,
      };
      const cases: ['post' | 'patch', string, object, string][] = [
        ['post', '/auth/signup', signup, 'name'],
        ['post', '/accounts', { name: blank, kind: 'cash' }, 'name'],
        ['post', '/categories', { name: blank, kind: 'expense' }, 'name'],
        ['post', '/transactions', { ...transaction(), description: blank }, 'description'],
        ['patch', `/transactions/${transactionId}`, { description: blank }, 'description'],
      ];
      for (const [method, path, body, field] of cases) {
        const response = await send(method, path, body);
        expect([path, response.status, response.body]).toEqual([
          path,
          400,
          {
            statusCode: 400,
            message: 'Validation failed',
            errors: [{ path: field, message: 'Cannot be blank' }],
          },
        ]);
      }
    }
  });

  it('does not lock out an account that already has one', async () => {
    const old = await makeUser(harness, 'blank-name');
    await harness.prisma.user.update({ where: { id: old.id }, data: { name: '\u3164' } });
    const { body } = await harness.http
      .post('/auth/login')
      .send({ email: old.email, password: 'integration-lane-password' })
      .expect(200);
    expect(body).toMatchObject({ id: old.id, name: '\u3164' });
    await dropUser(harness, old);
  });
});

describe('a NUL character', () => {
  it('answers 400 and names the field, in every free text', async () => {
    const categoryId = user.categories.get('Groceries');
    const matcher = { type: 'contains', value: 'a\0b' };
    const cases: ['post' | 'put' | 'patch' | 'get', string, object | undefined, string][] = [
      ['post', '/transactions', { ...transaction(), description: 'a\0b' }, 'description'],
      ['post', '/transactions', { ...transaction(), notes: 'a\0b' }, 'notes'],
      ['patch', `/transactions/${transactionId}`, { description: 'a\0b' }, 'description'],
      ['get', '/transactions?search=a%00b', undefined, 'search'],
      ['post', '/accounts', { name: 'a\0b', kind: 'cash' }, 'name'],
      ['post', '/categories', { name: 'a\0b', kind: 'expense' }, 'name'],
      ['post', '/rules', { categoryId, matcher }, 'matcher'],
      [
        'post',
        '/auth/signup',
        { email: 'nul@integration.local', password: 'long-enough-password', name: 'a\0b' },
        'name',
      ],
    ];
    for (const [method, path, body, field] of cases) {
      const response = await send(method, path, body);
      expect([path, response.status, response.body]).toEqual([
        path,
        400,
        {
          statusCode: 400,
          message: 'Validation failed',
          errors: [{ path: field, message: NUL_MESSAGE }],
        },
      ]);
    }
  });

  it('answers 400 where no schema looks: ids in the path, cursors, form fields', async () => {
    const cursor = Buffer.from('2026-01-01|a\0b').toString('base64url');
    const responses = [
      await send('patch', '/transactions/a%00b', { description: 'x' }),
      await send('get', '/imports/a%00b'),
      await send('post', '/alerts/a%00b/read'),
      await send('get', `/transactions?cursor=${cursor}`),
      await upload('Fecha;Concepto;Importe\n01/02/2026;x;-1,50\n', 'x.csv', 'a\0b'),
    ];
    for (const response of responses) {
      expect(response.body).toEqual({ statusCode: 400, message: NUL_MESSAGE });
    }
  });

  it('is dropped from a statement, which still imports', async () => {
    const { body } = await upload(
      'Fecha;Concepto;Importe\n01/03/2026;Caf\0e solo;-1,50\n0\0x;Mal\0a;-1,50\n',
    ).expect(201);
    const preview = body as { importId: string; rows: { description: string; status: string }[] };
    expect(preview.rows.map((row) => [row.description, row.status])).toEqual([
      ['Cafe solo', 'new'],
      ['Mala', 'error'],
    ]);
    const commit = await send('post', `/imports/${preview.importId}/commit`, {}).expect(200);
    expect(commit.body).toMatchObject({ imported: 1 });
  });
});
