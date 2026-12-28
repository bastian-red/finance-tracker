import type { AccountKind } from '@fin/shared';

export const ACCOUNT_KINDS: Record<AccountKind, string> = {
  checking: 'Current account',
  savings: 'Savings',
  card: 'Card',
  cash: 'Cash',
};
