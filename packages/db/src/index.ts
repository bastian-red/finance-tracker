import { PrismaPg } from '@prisma/adapter-pg';

import type { PrismaClient } from './generated/client';

export * from './generated/client';

/** How long a query waits for a free connection, or for Postgres to answer at all. */
const CONNECTION_TIMEOUT_MS = 10_000;

/**
 * What every PrismaClient in this repo is constructed with.
 *
 * The `pg` driver ignores `schema` and `connection_limit` in the URL, which Prisma's
 * own engine used to read, and waits for a connection forever by default.
 */
export function prismaOptions(url = process.env.DATABASE_URL): { adapter: PrismaPg } {
  if (!url) throw new Error('DATABASE_URL is not set');
  const params = new URL(url).searchParams;
  const limit = Number(params.get('connection_limit'));
  return {
    adapter: new PrismaPg(
      {
        connectionString: url,
        connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
        // The adapter drops time zone offsets, so the session has to be in UTC.
        options: '-c TimeZone=UTC',
        ...(limit > 0 && { max: limit }),
      },
      { schema: params.get('schema') ?? undefined },
    ),
  };
}

/**
 * Prove Postgres answers, or throw a sentence that says why. `$connect()` is not
 * enough: with the `pg` driver it opens nothing and succeeds without a database.
 */
export async function pingDatabase(prisma: Pick<PrismaClient, '$queryRaw'>): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (err) {
    const { code, meta } = err as {
      code?: string;
      meta?: { driverAdapterError?: { cause?: { originalMessage?: string; kind?: string } } };
    };
    const cause = meta?.driverAdapterError?.cause;
    throw new Error(
      `Cannot reach Postgres: ${cause?.originalMessage ?? cause?.kind ?? code ?? String(err)}`,
      { cause: err },
    );
  }
}

/** A write that expected a row and found none. The one code Prisma raises by itself. */
export const PRISMA_NOT_FOUND = 'P2025';

/** Postgres SQLSTATEs we branch on. */
export const PG_UNIQUE_VIOLATION = '23505';
export const PG_FOREIGN_KEY_VIOLATION = '23503';
export const PG_CHECK_VIOLATION = '23514';
/** Text the database cannot hold: in practice, a NUL character. */
export const PG_UNSTORABLE_TEXT = '22021';
/** An EXCLUDE constraint. Prisma has no code of its own for it. */
export const PG_EXCLUSION_VIOLATION = '23P01';

/**
 * Names of the invariants declared in `20260801121000_ledger_invariants`.
 *
 * Code that catches a constraint violation looks for these, not for the wording
 * around them: Postgres messages are localised and reworded between versions, and
 * the quoted constraint name is the part that does not change.
 */
export const BUDGET_NO_OVERLAP = 'budgets_no_overlapping_periods';
export const BUDGET_RANGE_ORDERED = 'budgets_period_ordered';
export const BUDGET_MONTH_ALIGNED = 'budgets_months_aligned';
export const BUDGET_LIMIT_POSITIVE = 'budgets_limit_positive';
export const ALERT_MONTH_ALIGNED = 'alerts_month_aligned';
export const TRANSACTION_EXTERNAL_ID_UNIQUE = 'transactions_account_id_external_id_key';
export const IMPORT_SHA_UNIQUE = 'imports_user_id_sha256_key';
export const ALERT_ONCE_PER_MONTH = 'alerts_budget_id_month_level_key';
export const CATEGORY_NAME_UNIQUE = 'categories_user_id_name_key';
export const ACCOUNT_NAME_UNIQUE = 'accounts_user_id_name_key';

/**
 * The Postgres error behind a Prisma one.
 *
 * Prisma reports a code of its own (`P2002` for a unique violation, `P2010` for raw
 * SQL, `P2039` for an error it has no name for, which is what an EXCLUDE or CHECK
 * constraint is) and keeps the driver's error under `meta`. A guard keyed on the
 * wrong one type-checks, compiles and never fires, and the budget conflict this
 * project is built around answers 500.
 */
function pgError(err: unknown): { code?: string; kind?: string; message: string } {
  const e = err as {
    code?: string;
    message?: string;
    meta?: {
      driverAdapterError?: {
        cause?: { originalCode?: string; originalMessage?: string; kind?: string };
      };
    };
  } | null;
  const driver = e?.meta?.driverAdapterError?.cause;
  return {
    code: driver?.originalCode ?? e?.code,
    kind: driver?.kind,
    message: driver?.originalMessage ?? e?.message ?? '',
  };
}

/**
 * Postgres did not answer, as opposed to refusing what was asked. A connection that
 * drops under a query arrives as `pg`'s own error, with no code.
 *
 * 57P01 to 57P03 are a server that is stopping or starting; 53300 is one with no
 * connection to spare.
 */
export function isUnavailable(err: unknown): boolean {
  const { code, kind, message } = pgError(err);
  return (
    kind === 'DatabaseNotReachable' ||
    kind === 'ConnectionClosed' ||
    /^(57P0[123]|53300|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE)$/u.test(code ?? '') ||
    /^(Connection terminated|Client has encountered a connection error|timeout exceeded when trying to connect)/u.test(
      message,
    )
  );
}

function violates(err: unknown, sqlState: string, constraint = ''): boolean {
  const e = pgError(err);
  return e.code === sqlState && e.message.includes(constraint);
}

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  return violates(err, PG_UNIQUE_VIOLATION, constraint);
}

export function isForeignKeyViolation(err: unknown, constraint?: string): boolean {
  return violates(err, PG_FOREIGN_KEY_VIOLATION, constraint);
}

export function isCheckViolation(err: unknown, constraint?: string): boolean {
  return violates(err, PG_CHECK_VIOLATION, constraint);
}

/**
 * An EXCLUDE constraint fired.
 *
 * For this schema that means one thing: two budgets for the same category cover
 * an overlapping range of months. It is the concurrency guard, so the caller's
 * job on catching it is to report a conflict, not to retry.
 */
export function isExclusionViolation(err: unknown, constraint?: string): boolean {
  return violates(err, PG_EXCLUSION_VIOLATION, constraint);
}

/** A NUL character reached Postgres, in a value or in a lookup. */
export function isUnstorableText(err: unknown): boolean {
  return violates(err, PG_UNSTORABLE_TEXT);
}

/** A write that expected an existing row and did not find one. */
export function isNotFound(err: unknown): boolean {
  return pgError(err).code === PRISMA_NOT_FOUND;
}

/**
 * Any violation that means "someone else got there first", as opposed to
 * "the request was malformed".
 *
 * The distinction matters at the HTTP boundary: the first is a 409 the user can
 * act on, the second is a 400. Collapsing them into a 500 is how a duplicate
 * budget becomes a support ticket.
 */
export function isConflict(err: unknown): boolean {
  return isUniqueViolation(err) || isExclusionViolation(err);
}
