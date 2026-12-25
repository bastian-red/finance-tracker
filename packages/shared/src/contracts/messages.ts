/**
 * Plain words for zod's own error texts.
 *
 * zod 4 says "Invalid input: expected string, received undefined", and those texts
 * reach people through the web forms and API clients through the 400 body. This is
 * registered once, for every schema. A message written on a schema still wins.
 */
import { z } from 'zod';

const EXPECTED: Record<string, string> = {
  string: 'Must be text',
  number: 'Must be a number',
  int: 'Must be a whole number',
  boolean: 'Must be true or false',
  array: 'Must be a list',
  object: 'Must be an object',
};

const count = (n: number | bigint, unit: string): string =>
  `${n} ${unit}${Number(n) === 1 ? '' : 's'}`;

function sizeMessage(
  origin: string,
  bound: number | bigint,
  side: 'least' | 'most',
  inclusive = true,
  exact = false,
): string {
  const unit = origin === 'string' ? 'character' : origin === 'array' ? 'item' : null;
  if (unit !== null) {
    if (exact) return `Must have exactly ${count(bound, unit)}`;
    if (side === 'least' && Number(bound) === 1) return 'Cannot be empty';
    return `Must have at ${side} ${count(bound, unit)}`;
  }
  if (inclusive) return `Must be at ${side} ${bound}`;
  return `Must be ${side === 'least' ? 'more' : 'less'} than ${bound}`;
}

export const plainMessage: z.core.$ZodErrorMap = (issue) => {
  if (issue.input === undefined && issue.code.startsWith('invalid_')) return 'Required';

  switch (issue.code) {
    case 'invalid_type':
      return EXPECTED[issue.expected] ?? 'Is not valid';
    case 'too_small':
      return sizeMessage(issue.origin, issue.minimum, 'least', issue.inclusive, issue.exact);
    case 'too_big':
      return sizeMessage(issue.origin, issue.maximum, 'most', issue.inclusive, issue.exact);
    case 'invalid_format':
      return issue.format === 'email' ? 'Must be a valid email address' : 'Has the wrong format';
    case 'invalid_value':
      return `Must be one of: ${issue.values.map(String).join(', ')}`;
    default:
      return 'Is not valid';
  }
};

z.config({ customError: plainMessage });
