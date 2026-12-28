import type { JSX } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Not found' };

export default function NotFound(): JSX.Element {
  return (
    <main className="auth-shell" id="main">
      <div className="auth-card">
        <h1>There is no page here</h1>
        <p>The address may be wrong, or what it pointed to was deleted. Your ledger is safe.</p>
        <Link className="btn btn-primary" href="/">
          Go to the dashboard
        </Link>
      </div>
    </main>
  );
}
