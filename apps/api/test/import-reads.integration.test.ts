/**
 * Proves: reading an import is safe to do twice at once, and reading one that
 * was already committed leaves it committed.
 *
 * Every `GET /imports/:id` rebuilds the preview from the stored bytes and writes
 * it back to `import_rows`. The web app issues two of those reads at the same
 * moment as a matter of routine: a server action that revalidates `/import`
 * re-renders the page inside its own response while the client's
 * `router.refresh()` asks for it again.
 *
 * What shipped broken without the row lock in `ImportsService.persist`: the two
 * rebuilds interleaved their `deleteMany` and `createMany`, the second insert hit
 * the `(import_id, line_number)` unique index, and the reader got a 409 ("That
 * change conflicts with something already stored") on a page that had only
 * looked at an import. The E2E suite saw it as a Next.js error page right after
 * "Upload and check" or "Commit", in roughly one run in three.
 *
 * What shipped broken without the committed check: the rebuild wrote
 * `status: 'ready'` unconditionally, so merely viewing a committed import
 * reopened it, and a second commit was accepted.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, dropUser, makeUser, type Harness, type ScratchUser } from './harness';

let harness: Harness;
let user: ScratchUser;

const ROWS = 40;

/** A Spanish bank export in miniature: semicolons, day-first dates, comma decimals. */
function statement(tag: string): Buffer {
  const lines = ['Fecha;Concepto;Importe'];
  for (let n = 1; n <= ROWS; n += 1) {
    const day = String(((n - 1) % 28) + 1).padStart(2, '0');
    const month = String(1 + Math.floor((n - 1) / 28)).padStart(2, '0');
    lines.push(`${day}/${month}/2026;Compra ${tag} ${n};-${n},${String(n).padStart(2, '0')}`);
  }
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

async function upload(tag: string): Promise<string> {
  const response = await harness.http
    .post('/imports')
    .set('Authorization', user.token)
    .field('accountId', user.accountId)
    .attach('file', statement(tag), `${tag}.csv`)
    .expect(201);
  return (response.body as { importId: string }).importId;
}

function read(importId: string) {
  return harness.http.get(`/imports/${importId}`).set('Authorization', user.token);
}

beforeAll(async () => {
  harness = await boot();
  user = await makeUser(harness, 'import-reads');
});

afterAll(async () => {
  await dropUser(harness, user);
  await harness.close();
});

describe('reading an import', () => {
  it('answers every one of many simultaneous reads, with the same rows', async () => {
    const importId = await upload('concurrent');

    const responses = await Promise.all(Array.from({ length: 8 }, () => read(importId)));

    expect(responses.map((response) => response.status)).toEqual(Array(8).fill(200));
    const totals = responses.map(
      (response) => (response.body as { counts: { total: number } }).counts.total,
    );
    expect(new Set(totals)).toEqual(new Set([ROWS]));
    expect(await harness.prisma.importRow.count({ where: { importId } })).toBe(ROWS);
  });

  it('leaves a committed import committed, so it cannot be committed twice', async () => {
    const importId = await upload('committed');
    await harness.http
      .post(`/imports/${importId}/commit`)
      .set('Authorization', user.token)
      .send({ skipLines: [] })
      .expect(200);

    const reads = await Promise.all([read(importId), read(importId)]);
    expect(reads.map((response) => response.status)).toEqual([200, 200]);
    expect((reads[0]!.body as { status: string }).status).toBe('committed');

    const stored = await harness.prisma.import.findUniqueOrThrow({ where: { id: importId } });
    expect(stored.status).toBe('committed');

    const again = await harness.http
      .post(`/imports/${importId}/commit`)
      .set('Authorization', user.token)
      .send({ skipLines: [] });
    expect(again.status).toBe(409);
    expect(await harness.prisma.transaction.count({ where: { importId } })).toBe(ROWS);
  });
});
