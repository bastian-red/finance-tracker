import type { Metadata } from 'next';
import Link from 'next/link';
import type { JSX } from 'react';
import { ACCOUNT_KINDS } from '../../../lib/account-kinds';
import { money } from '../../../lib/format';
import { fetchAccounts } from '../../../lib/queries';
import { requireUser } from '../../../lib/session';
import { CreateAccountForm, EditAccountForm } from './account-forms';

export const metadata: Metadata = { title: 'Accounts' };

export default async function AccountsPage(): Promise<JSX.Element> {
  const user = await requireUser();
  const accounts = await fetchAccounts();
  const groups = [
    { heading: 'Open', list: accounts.filter((account) => !account.archived) },
    { heading: 'Archived', list: accounts.filter((account) => account.archived) },
  ];

  return (
    <>
      <div className="page-head">
        <div className="stack-tight">
          <h1>Accounts</h1>
          <p>
            Reports and budgets add every account together. Moving money between two of yours is one
            row out and one row in, and both count.
          </p>
        </div>
      </div>

      <section className="card" aria-labelledby="create-heading">
        <div className="card-head">
          <h2 id="create-heading">Add an account</h2>
          <p>In {user.currency}, like the rest of your ledger.</p>
        </div>
        <CreateAccountForm currency={user.currency} />
      </section>

      {groups.map(({ heading, list }) =>
        // Nothing archived is the usual state and needs no section of its own.
        heading === 'Archived' && list.length === 0 ? null : (
          <section className="card" aria-labelledby={`${heading}-heading`} key={heading}>
            <div className="card-head">
              <h2 id={`${heading}-heading`}>{heading}</h2>
              {heading === 'Archived' ? (
                <p>Their transactions still count. No new ones can be added.</p>
              ) : null}
            </div>
            {list.length === 0 ? (
              <p className="empty">No open account. Add one above to enter transactions.</p>
            ) : (
              <ul className="stack">
                {list.map((account) => (
                  <li className="card" key={account.id}>
                    <div className="card-head">
                      <h3>{account.name}</h3>
                      <p>
                        {ACCOUNT_KINDS[account.kind]}.{' '}
                        <span className="num">
                          {money(account.balanceMinor, {
                            currency: account.currency,
                            locale: user.locale,
                          })}
                        </span>{' '}
                        now. <Link href={`/transactions?accountId=${account.id}`}>Its rows</Link>
                      </p>
                    </div>
                    <EditAccountForm account={account} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ),
      )}
    </>
  );
}
