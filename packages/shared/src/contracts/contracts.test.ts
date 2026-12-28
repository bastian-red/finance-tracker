import { describe, expect, it } from 'vitest';
import {
  amountMinorSchema,
  budgetSchema,
  budgetStatusQuerySchema,
  calendarDaySchema,
  commitImportSchema,
  createBudgetSchema,
  categorySchema,
  createAccountSchema,
  createCategorySchema,
  createTransactionSchema,
  matcherSchema,
  reportQuerySchema,
  sessionUserSchema,
  signupSchema,
  transactionQuerySchema,
  updateTransactionSchema,
} from './index';

/**
 * These tests are about the boundary, not about zod.
 *
 * There is no value in asserting that `z.string()` rejects a number. What is
 * worth pinning is every place the contract encodes a decision the rest of the
 * app depends on: that an amount can never arrive as a decimal, that a day can
 * never arrive as an instant, and that the query defaults are the ones the API
 * and the web app both assume.
 */
describe('a name somebody typed', () => {
  const names = {
    signup: (name: string) =>
      signupSchema.safeParse({ email: 'a@b.test', password: 'long-enough', name }),
    account: (name: string) => createAccountSchema.safeParse({ name, kind: 'cash' }),
    category: (name: string) => createCategorySchema.safeParse({ name, kind: 'expense' }),
    transaction: (name: string) => updateTransactionSchema.safeParse({ description: name }),
  };

  it.each(Object.entries(names))('for a %s is refused when nobody could see it', (_what, parse) => {
    for (const blank of [
      '',
      '   ',
      '\t\n',
      '\u00a0',
      '\u200b',
      '\u3164',
      '\u2800',
      ' \u200d\ufe0f ',
    ]) {
      const result = parse(blank);
      expect(result.success, JSON.stringify(blank)).toBe(false);
      expect(result.error?.issues[0]?.message).toBe('Cannot be blank');
    }
    for (const seen of ['Ana', '\u4f60\u597d', '7', '\u{1f3e0}'])
      expect(parse(seen).success).toBe(true);
  });

  it('loses the spaces around it, and keeps the joiners inside it', () => {
    expect(names.signup('  Ana Ruiz  ').data?.name).toBe('Ana Ruiz');
    expect(names.signup('\u0646\u200c\u0645').data?.name).toBe('\u0646\u200c\u0645');
  });

  it('stored before this rule still loads', () => {
    const user = {
      id: 'u',
      email: 'a@b.test',
      name: '   ',
      locale: 'es-ES',
      timeZone: 'UTC',
      currency: 'EUR',
    };
    expect(sessionUserSchema.safeParse(user).success).toBe(true);
    expect(
      categorySchema.safeParse({ id: 'c', name: '\u3164', kind: 'expense', colorSlot: 0 }).success,
    ).toBe(true);
  });
});

describe('amounts cross the wire as integer minor units', () => {
  it('accepts an integer count of cents', () => {
    expect(amountMinorSchema.parse(-8990)).toBe(-8990);
    expect(amountMinorSchema.parse(0)).toBe(0);
  });

  it('rejects a decimal, which is the whole point', () => {
    // If `12.34` were accepted here it would be stored as 12 cents or as 1234
    // depending on which layer rounded first, and both are wrong.
    const result = amountMinorSchema.safeParse(12.34);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/integer minor units/);
  });

  it('rejects an amount the column cannot hold', () => {
    // int4 range. Rejecting here is a 400 with a readable message instead of a
    // Postgres "integer out of range" 500 three layers down.
    expect(amountMinorSchema.safeParse(2_147_483_648).success).toBe(false);
    expect(amountMinorSchema.safeParse(-2_147_483_649).success).toBe(false);
    expect(amountMinorSchema.safeParse(2_147_483_647).success).toBe(true);
  });
});

describe('days cross the wire as strings', () => {
  it('accepts YYYY-MM-DD', () => {
    expect(calendarDaySchema.parse('2026-03-09')).toBe('2026-03-09');
  });

  it.each(['2026-03-09T00:00:00.000Z', '09/03/2026', '2026-3-9'])('rejects %s', (value) => {
    // An instant would be read back in the browser's zone, which files the
    // first of the month under the previous month everywhere west of UTC.
    expect(calendarDaySchema.safeParse(value).success).toBe(false);
  });
});

const issuesOf = (result: {
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}): string[] =>
  (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}: ${issue.message}`);

describe('days and months have to exist', () => {
  const NO_DAY = 'That day does not exist in the calendar';
  const NO_MONTH = 'That month does not exist in the calendar';
  const transaction = { accountId: 'a1', amountMinor: -1, description: 'Coffee' };
  const budget = { categoryId: 'c1', limitMinor: 1 };

  it.each(['2026-02-31', '2026-13-45', '2027-02-29', '2026-04-00', '0000-01-01'])(
    'names the field that says %s',
    (value) => {
      expect(
        issuesOf(createTransactionSchema.safeParse({ ...transaction, bookedOn: value })),
      ).toEqual([`bookedOn: ${NO_DAY}`]);
      expect(issuesOf(updateTransactionSchema.safeParse({ bookedOn: value }))).toEqual([
        `bookedOn: ${NO_DAY}`,
      ]);
      expect(issuesOf(transactionQuerySchema.safeParse({ from: value, to: value }))).toEqual([
        `from: ${NO_DAY}`,
        `to: ${NO_DAY}`,
      ]);
    },
  );

  it.each(['2027-13', '2027-00', '0000-05'])('names the field that says %s', (value) => {
    expect(
      issuesOf(
        createBudgetSchema.safeParse({ ...budget, effectiveFrom: value, effectiveTo: value }),
      ),
    ).toEqual([`effectiveFrom: ${NO_MONTH}`, `effectiveTo: ${NO_MONTH}`]);
    expect(issuesOf(budgetStatusQuerySchema.safeParse({ month: value }))).toEqual([
      `month: ${NO_MONTH}`,
    ]);
    expect(issuesOf(reportQuerySchema.safeParse({ month: value }))).toEqual([`month: ${NO_MONTH}`]);
  });

  it('keeps leap days', () => {
    expect(calendarDaySchema.parse('2028-02-29')).toBe('2028-02-29');
    expect(calendarDaySchema.parse('2000-02-29')).toBe('2000-02-29');
  });

  it('keeps the format text for something that is not a date at all', () => {
    expect(issuesOf(calendarDaySchema.safeParse('yesterday'))).toEqual([
      ': Expected a calendar day, YYYY-MM-DD',
    ]);
  });

  it('refuses a year before 1900 from a person, and still reads a stored one', () => {
    const old = 'Must be in the year 1900 or later';
    expect(issuesOf(updateTransactionSchema.safeParse({ bookedOn: '0026-01-01' }))).toEqual([
      `bookedOn: ${old}`,
    ]);
    expect(issuesOf(transactionQuerySchema.safeParse({ from: '1899-12-31' }))).toEqual([
      `from: ${old}`,
    ]);
    expect(
      issuesOf(
        createBudgetSchema.safeParse({
          ...budget,
          effectiveFrom: '0026-01',
          effectiveTo: '1899-12',
        }),
      ),
    ).toEqual([`effectiveFrom: ${old}`, `effectiveTo: ${old}`]);
    expect(issuesOf(budgetStatusQuerySchema.safeParse({ month: '0026-01' }))).toEqual([
      `month: ${old}`,
    ]);
    expect(issuesOf(reportQuerySchema.safeParse({ month: '1899-12' }))).toEqual([`month: ${old}`]);
    expect(reportQuerySchema.safeParse({ month: '1900-01' }).success).toBe(true);
    expect(calendarDaySchema.safeParse('1026-01-01').success).toBe(true);
  });
});

describe('error texts are plain', () => {
  it('for a missing, a wrong and an empty value', () => {
    expect(
      issuesOf(
        createTransactionSchema.safeParse({ accountId: 7, amountMinor: '1', description: '' }),
      ),
    ).toEqual([
      'accountId: Must be text',
      'bookedOn: Required',
      'amountMinor: Must be a number',
      'description: Cannot be blank',
    ]);
  });

  it('for the sign-up form', () => {
    const form = { name: 'x'.repeat(121), email: 'nope', password: 'short', currency: 'eur' };
    expect(issuesOf(signupSchema.safeParse(form))).toEqual([
      'email: Must be a valid email address',
      'password: Must have at least 10 characters',
      'name: Must have at most 120 characters',
      'currency: Expected a three-letter ISO 4217 code',
    ]);
  });

  it('for numbers, choices and whole payloads', () => {
    expect(
      issuesOf(createCategorySchema.safeParse({ name: 'a', kind: 'other', colorSlot: 1.5 })),
    ).toEqual(['kind: Must be one of: income, expense', 'colorSlot: Must be a whole number']);
    expect(issuesOf(transactionQuerySchema.safeParse({ limit: '5000' }))).toEqual([
      'limit: Must be at most 200',
    ]);
    expect(issuesOf(transactionQuerySchema.safeParse({ limit: 'many' }))).toEqual([
      'limit: Must be a number',
    ]);
    expect(issuesOf(matcherSchema.safeParse({ type: 'glob', value: '*' }))).toEqual([
      'type: Is not valid',
    ]);
    expect(issuesOf(createCategorySchema.safeParse('text'))).toEqual([': Must be an object']);
    expect(issuesOf(createCategorySchema.safeParse(undefined))).toEqual([': Required']);
  });
});

describe('transaction creation', () => {
  it('requires a description, because a blank ledger row is unreadable', () => {
    const base = { accountId: 'a1', bookedOn: '2026-03-09', amountMinor: -1200 };
    expect(createTransactionSchema.safeParse({ ...base, description: '' }).success).toBe(false);
    expect(createTransactionSchema.safeParse({ ...base, description: 'Coffee' }).success).toBe(
      true,
    );
  });

  it('allows an explicit null category, meaning uncategorised', () => {
    const parsed = createTransactionSchema.parse({
      accountId: 'a1',
      bookedOn: '2026-03-09',
      amountMinor: -1200,
      description: 'Coffee',
      categoryId: null,
    });
    expect(parsed.categoryId).toBeNull();
  });
});

describe('transaction query defaults', () => {
  it('defaults the page size both sides agree on', () => {
    expect(transactionQuerySchema.parse({}).limit).toBe(50);
  });

  it('coerces the query string, because URLSearchParams only has strings', () => {
    const parsed = transactionQuerySchema.parse({ limit: '25', uncategorised: 'true' });
    expect(parsed.limit).toBe(25);
    expect(parsed.uncategorised).toBe(true);
  });

  it('caps the page size so one request cannot ask for the whole ledger', () => {
    expect(transactionQuerySchema.safeParse({ limit: '5000' }).success).toBe(false);
  });
});

describe('matchers', () => {
  it('discriminates on type', () => {
    expect(matcherSchema.parse({ type: 'contains', value: 'mercadona' })).toEqual({
      type: 'contains',
      value: 'mercadona',
    });
    expect(matcherSchema.safeParse({ type: 'glob', value: '*' }).success).toBe(false);
  });

  it('caps a regex at a length a person can still read', () => {
    expect(matcherSchema.safeParse({ type: 'regex', value: 'a'.repeat(201) }).success).toBe(false);
  });
});

describe('budgets', () => {
  it('refuses a zero or negative limit', () => {
    const base = { id: 'b1', categoryId: 'c1', effectiveFrom: '2026-01', effectiveTo: null };
    expect(budgetSchema.safeParse({ ...base, limitMinor: 0 }).success).toBe(false);
    expect(budgetSchema.safeParse({ ...base, limitMinor: -100 }).success).toBe(false);
    expect(budgetSchema.safeParse({ ...base, limitMinor: 40_000 }).success).toBe(true);
  });

  it('treats a null end month as still in force', () => {
    const parsed = budgetSchema.parse({
      id: 'b1',
      categoryId: 'c1',
      limitMinor: 40_000,
      effectiveFrom: '2026-01',
      effectiveTo: null,
    });
    expect(parsed.effectiveTo).toBeNull();
  });
});

describe('import commit', () => {
  it('defaults to skipping nothing, so the caller must be explicit', () => {
    expect(commitImportSchema.parse({}).skipLines).toEqual([]);
  });

  it('caps the skip list rather than accepting an unbounded array', () => {
    expect(commitImportSchema.safeParse({ skipLines: new Array(20_001).fill(1) }).success).toBe(
      false,
    );
  });
});
