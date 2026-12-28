'use client';

import { useRouter } from 'next/navigation';
import { startTransition, type JSX } from 'react';

/** A page whose data did not arrive. The bar above it stays, so there is a way out. */
export default function PageError({ reset }: { error: Error; reset: () => void }): JSX.Element {
  const router = useRouter();

  return (
    <div className="stack" role="alert">
      <h1>This page could not load</h1>
      <p>
        The server is not answering. Nothing in your ledger is lost. Try again in a moment, or see
        which part is down on the Status page.
      </p>
      <div className="row">
        <button
          className="btn btn-primary"
          type="button"
          onClick={() =>
            startTransition(() => {
              router.refresh();
              reset();
            })
          }
        >
          Try again
        </button>
      </div>
    </div>
  );
}
