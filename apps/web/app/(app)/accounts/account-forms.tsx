'use client';

import type { Account, AccountKind } from '@fin/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent, type JSX } from 'react';
import { Field } from '../../../components/field';
import { Notice } from '../../../components/notice';
import type { ActionResult } from '../../../lib/action-result';
import { ACCOUNT_KINDS } from '../../../lib/account-kinds';
import {
  archiveAccountAction,
  createAccountAction,
  deleteAccountAction,
  updateAccountAction,
} from './actions';

function useSubmit() {
  const router = useRouter();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  return {
    result,
    pending,
    run: (action: () => Promise<ActionResult>) => {
      setResult(null);
      startTransition(async () => {
        const outcome = await action();
        setResult(outcome);
        if (outcome.ok) router.refresh();
      });
    },
  };
}

function KindSelect({ id, kind }: { id: string; kind: AccountKind }): JSX.Element {
  return (
    <div className="field">
      <label htmlFor={id}>Kind</label>
      <select id={id} name="kind" defaultValue={kind}>
        {Object.entries(ACCOUNT_KINDS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}

const reasonFor = (result: ActionResult | null, field: string): string | undefined =>
  result && !result.ok ? result.fields?.[field] : undefined;

export function CreateAccountForm({ currency }: { currency: string }): JSX.Element {
  const { result, pending, run } = useSubmit();
  // Remounts the fields after a save, so the next account starts from an empty form.
  const [formKey, setFormKey] = useState(0);

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(async () => {
      const outcome = await createAccountAction(form);
      if (outcome.ok) setFormKey((key) => key + 1);
      return outcome;
    });
  }

  return (
    <form className="stack" onSubmit={onSubmit}>
      <Notice result={result} />
      <div className="grid-3" key={formKey}>
        <Field
          id="new-account-name"
          label="Name"
          name="name"
          required
          maxLength={80}
          error={reasonFor(result, 'name')}
        />
        <KindSelect id="new-account-kind" kind="savings" />
        <Field
          id="new-account-balance"
          label={`Balance to start from (${currency})`}
          name="openingBalance"
          className="num"
          inputMode="decimal"
          autoComplete="off"
          hint="What it held before the first transaction you will enter. Empty means zero."
          error={reasonFor(result, 'openingBalanceMinor')}
        />
      </div>
      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={pending}>
          {pending ? 'Saving...' : 'Add account'}
        </button>
      </div>
    </form>
  );
}

export function EditAccountForm({ account }: { account: Account }): JSX.Element {
  const { result, pending, run } = useSubmit();
  const [confirming, setConfirming] = useState(false);
  const id = `account-${account.id}`;

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    run(() => updateAccountAction(account.id, form));
  }

  return (
    <form className="stack-tight" onSubmit={onSubmit} aria-label={account.name}>
      <Notice result={result} />
      <div className="grid-2">
        <Field
          id={`${id}-name`}
          label="Name"
          name="name"
          required
          maxLength={80}
          defaultValue={account.name}
          error={reasonFor(result, 'name')}
        />
        <KindSelect id={`${id}-kind`} kind={account.kind} />
      </div>
      <div className="row">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? 'Saving...' : 'Save'}
        </button>
        {/* Archiving is undone with one press, so it does not ask. */}
        <button
          className="btn btn-quiet"
          type="button"
          disabled={pending}
          onClick={() => run(() => archiveAccountAction(account.id, !account.archived))}
        >
          {account.archived ? 'Open again' : 'Archive'}
        </button>
        {confirming ? (
          <>
            <button
              className="btn"
              type="button"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
                run(() => deleteAccountAction(account.id));
              }}
            >
              Yes, delete {account.name}
            </button>
            <button className="btn btn-quiet" type="button" onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button
            className="btn btn-quiet"
            type="button"
            disabled={pending}
            onClick={() => setConfirming(true)}
          >
            Delete
          </button>
        )}
      </div>
      <p className="tile-note" role="status">
        {confirming ? 'Only an account with no transactions can be deleted. This is final.' : ''}
      </p>
    </form>
  );
}
