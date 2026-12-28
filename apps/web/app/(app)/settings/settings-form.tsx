'use client';

import type { SessionUser } from '@fin/shared';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent, type JSX } from 'react';
import { Field } from '../../../components/field';
import { Notice } from '../../../components/notice';
import type { ActionResult } from '../../../lib/action-result';
import { money } from '../../../lib/format';
import { saveSettingsAction } from './actions';

export function SettingsForm({
  user,
  locales,
  timeZones,
  now,
}: {
  user: SessionUser;
  locales: readonly { tag: string; name: string }[];
  timeZones: readonly string[];
  /** From the server, so the first render says the same thing in both places. */
  now: number;
}): JSX.Element {
  const router = useRouter();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [locale, setLocale] = useState(user.locale);
  const [timeZone, setTimeZone] = useState(user.timeZone);

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setResult(null);
    startTransition(async () => {
      const outcome = await saveSettingsAction(form);
      setResult(outcome);
      if (outcome.ok) router.refresh();
    });
  }

  const moment = new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone,
  }).format(now);

  return (
    <form className="stack" onSubmit={onSubmit}>
      <Notice result={result} />
      <Field
        label="Name"
        name="name"
        required
        maxLength={120}
        autoComplete="name"
        defaultValue={user.name}
        error={result && !result.ok ? result.fields?.name : undefined}
      />
      <div className="grid-2">
        <div className="field">
          <label htmlFor="locale">Write amounts and dates as in</label>
          <select
            id="locale"
            name="locale"
            value={locale}
            onChange={(event) => setLocale(event.target.value)}
          >
            {locales.map(({ tag, name }) => (
              <option key={tag} value={tag}>
                {name}
              </option>
            ))}
          </select>
          <span className="field-hint">
            It also decides how a bank statement is read when its amounts could mean two things.
          </span>
        </div>
        <div className="field">
          <label htmlFor="timeZone">Time zone</label>
          <select
            id="timeZone"
            name="timeZone"
            value={timeZone}
            onChange={(event) => setTimeZone(event.target.value)}
          >
            {timeZones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
          <span className="field-hint">Decides when your month starts and ends.</span>
        </div>
      </div>
      <p data-testid="preview">
        Looks like{' '}
        <strong className="num">{money(-123_456, { currency: user.currency, locale })}</strong> on{' '}
        <strong>{moment}</strong>.
      </p>
      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={pending}>
          {pending ? 'Saving...' : 'Save settings'}
        </button>
      </div>
    </form>
  );
}
