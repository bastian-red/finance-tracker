import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from './api';

const answer = (status: number, body: object): void => {
  vi.stubGlobal('fetch', async () => Response.json(body, { status }));
};

afterEach(() => vi.unstubAllGlobals());

describe('a request the API refuses', () => {
  it('says which field and why', async () => {
    answer(400, {
      statusCode: 400,
      message: 'Validation failed',
      errors: [
        { path: 'bookedOn', message: 'That day does not exist in the calendar' },
        { path: '', message: 'Required' },
      ],
    });
    await expect(apiRequest('/transactions', null)).rejects.toMatchObject({
      status: 400,
      message: 'bookedOn: That day does not exist in the calendar; Required',
    });
  });

  it('keeps the sentence and the path when no field is named', async () => {
    answer(409, { statusCode: 409, message: 'That name is taken.' });
    await expect(apiRequest('/categories', null)).rejects.toMatchObject({
      message: 'That name is taken. (/categories)',
    });
  });
});
