import { describe, expect, it } from 'vitest';
import {
  ALERT_ONCE_PER_MONTH,
  BUDGET_LIMIT_POSITIVE,
  BUDGET_NO_OVERLAP,
  IMPORT_SHA_UNIQUE,
  isCheckViolation,
  isConflict,
  isExclusionViolation,
  isForeignKeyViolation,
  isNotFound,
  isUnavailable,
  isUniqueViolation,
  isUnstorableText,
  prismaOptions,
} from './index';

/**
 * Every shape below is copied from a real failure against Postgres 16.
 *
 * Prisma wraps the driver's error, and its own `code` says how the statement was
 * sent more often than what went wrong: `P2002` for a unique violation through the
 * typed client, `P2010` for any failure in raw SQL, `P2039` for a constraint it has
 * no name for. A guard written against one of them passes review, passes typecheck,
 * and silently never fires on the other paths.
 */
const violation = (prismaCode: string, originalCode: string, originalMessage: string) => ({
  name: 'PrismaClientKnownRequestError',
  code: prismaCode,
  message: 'Invalid `prisma.budget.create()` invocation',
  meta: {
    modelName: 'Budget',
    driverAdapterError: {
      name: 'DriverAdapterError',
      cause: { originalCode, originalMessage, kind: 'postgres' },
    },
  },
});

const duplicate = (prismaCode: string, constraint: string) =>
  violation(prismaCode, '23505', `duplicate key value violates unique constraint "${constraint}"`);

const overlap = (prismaCode: string) =>
  violation(
    prismaCode,
    '23P01',
    `conflicting key value violates exclusion constraint "${BUDGET_NO_OVERLAP}"`,
  );

const foreignKey = violation(
  'P2003',
  '23503',
  'insert or update on table "rules" violates foreign key constraint "rules_category_id_fkey"',
);

const check = violation(
  'P2039',
  '23514',
  `new row for relation "budgets" violates check constraint "${BUDGET_LIMIT_POSITIVE}"`,
);

/** Raised by Prisma itself, so there is no driver error behind it. */
const missing = {
  name: 'PrismaClientKnownRequestError',
  code: 'P2025',
  message: 'An operation failed because it depends on one or more records that were required',
  meta: { modelName: 'Budget', operation: 'an update' },
};

describe('unique violations', () => {
  it.each(['P2002', 'P2010'])('is recognised by constraint name when Prisma says %s', (code) => {
    const err = duplicate(code, ALERT_ONCE_PER_MONTH);
    expect(isUniqueViolation(err)).toBe(true);
    expect(isUniqueViolation(err, ALERT_ONCE_PER_MONTH)).toBe(true);
    expect(isUniqueViolation(err, IMPORT_SHA_UNIQUE)).toBe(false);
  });

  it('does not fire on a different violation', () => {
    expect(isUniqueViolation(missing)).toBe(false);
    expect(isUniqueViolation(foreignKey)).toBe(false);
  });
});

describe('exclusion violations', () => {
  it.each(['P2039', 'P2010'])('is the only signal that two budgets overlap (%s)', (code) => {
    const err = overlap(code);
    expect(isExclusionViolation(err)).toBe(true);
    expect(isExclusionViolation(err, BUDGET_NO_OVERLAP)).toBe(true);
    expect(isExclusionViolation(err, ALERT_ONCE_PER_MONTH)).toBe(false);
  });

  it('is not a unique violation, which is the mistake worth preventing', () => {
    // Catching `isUniqueViolation` around a budget write looks right and never
    // fires, so the 409 the UI expects arrives as a 500 instead.
    expect(isUniqueViolation(overlap('P2039'))).toBe(false);
  });

  it('does not invent a code from a message that merely mentions one', () => {
    // A user's own transaction description can contain anything.
    const err = violation('P2039', '22021', 'the description was "SEPA 23P01 TRANSFER"');
    expect(isExclusionViolation(err)).toBe(false);
    expect(isConflict(err)).toBe(false);
  });
});

describe('other classifications', () => {
  it('recognises a foreign key violation', () => {
    expect(isForeignKeyViolation(foreignKey)).toBe(true);
    expect(isForeignKeyViolation(check)).toBe(false);
  });

  it('recognises a check violation by constraint name', () => {
    expect(isCheckViolation(check)).toBe(true);
    expect(isCheckViolation(check, BUDGET_LIMIT_POSITIVE)).toBe(true);
    expect(isCheckViolation(check, BUDGET_NO_OVERLAP)).toBe(false);
  });

  it('recognises a NUL character, which text cannot hold', () => {
    const message = 'invalid byte sequence for encoding "UTF8": 0x00';
    expect(isUnstorableText(violation('P2039', '22021', message))).toBe(true);
    expect(isUnstorableText(check)).toBe(false);
  });

  it('recognises a missing row', () => {
    expect(isNotFound(missing)).toBe(true);
    expect(isNotFound(foreignKey)).toBe(false);
  });
});

describe('isConflict', () => {
  it('covers both "someone got there first" cases and nothing else', () => {
    expect(isConflict(duplicate('P2002', ALERT_ONCE_PER_MONTH))).toBe(true);
    expect(isConflict(overlap('P2039'))).toBe(true);
    // A malformed request is a 400, not a 409. Collapsing them loses the
    // distinction the UI needs to tell the user what to do next.
    expect(isConflict(check)).toBe(false);
    expect(isConflict(foreignKey)).toBe(false);
  });
});

describe('inputs that are not errors', () => {
  it.each([null, undefined, 'boom', 42, [], new Error('plain')])(
    'returns false for %s',
    (value) => {
      expect(isUniqueViolation(value)).toBe(false);
      expect(isExclusionViolation(value)).toBe(false);
      expect(isConflict(value)).toBe(false);
    },
  );
});

describe('prismaOptions', () => {
  const read = (url: string): { config: Record<string, unknown>; options: unknown } =>
    prismaOptions(url).adapter as never;

  it('honours what the driver ignores in the URL, and never waits forever', () => {
    const { config, options } = read(
      'postgresql://u:p@localhost:5432/fin?schema=ledger&connection_limit=3',
    );
    expect(config).toMatchObject({ max: 3, connectionTimeoutMillis: 10_000 });
    expect(options).toEqual({ schema: 'ledger' });
  });

  it('leaves the pool size to the driver when the URL does not state one', () => {
    expect(read('postgresql://u:p@localhost:5432/fin').config).not.toHaveProperty('max');
  });

  it('refuses to start without a URL', () => {
    expect(() => prismaOptions('')).toThrow(/DATABASE_URL/);
  });
});

describe('isUnavailable', () => {
  const adapter = (cause: object) => ({
    code: 'P2010',
    message: 'x',
    meta: { driverAdapterError: { cause } },
  });

  it.each([
    adapter({ kind: 'DatabaseNotReachable' }),
    adapter({ kind: 'ConnectionClosed' }),
    adapter({ originalCode: '57P01', originalMessage: 'terminating connection' }),
    new Error('Connection terminated unexpectedly'),
    Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }),
  ])('knows that Postgres is away: %o', (error) => {
    expect(isUnavailable(error)).toBe(true);
  });

  it.each([
    adapter({ originalCode: '23505', originalMessage: 'dup' }),
    new Error('boom'),
    null,
    {},
  ])('leaves %o alone', (error) => {
    expect(isUnavailable(error)).toBe(false);
  });
});
