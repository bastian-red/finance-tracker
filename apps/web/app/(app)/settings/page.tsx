import type { Metadata } from 'next';
import type { JSX } from 'react';
import { localeChoices, timeZoneChoices } from '../../../lib/locales';
import { requireUser } from '../../../lib/session';
import { SettingsForm } from './settings-form';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage(): Promise<JSX.Element> {
  const user = await requireUser();
  return (
    <>
      <div className="page-head">
        <div className="stack-tight">
          <h1>Settings</h1>
          <p>
            Your ledger is kept in {user.currency}. That cannot be changed: every amount in it is
            already in that currency.
          </p>
        </div>
      </div>
      <section className="card" aria-label="Your settings">
        <SettingsForm
          user={user}
          locales={localeChoices(user.locale)}
          timeZones={timeZoneChoices(user.timeZone)}
          now={Date.now()}
        />
      </section>
    </>
  );
}
