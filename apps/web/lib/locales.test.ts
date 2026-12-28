import { updateProfileSchema } from '@fin/shared';
import { describe, expect, it } from 'vitest';
import { localeChoices, timeZoneChoices } from './locales';

describe('the choices on the settings page', () => {
  it('always include the stored value, once', () => {
    expect(localeChoices('fi-FI').filter(({ tag }) => tag === 'fi-FI')).toHaveLength(1);
    expect(localeChoices('es-ES').filter(({ tag }) => tag === 'es-ES')).toHaveLength(1);
    expect(timeZoneChoices('Etc/GMT+3')).toContain('Etc/GMT+3');
  });

  it('are all accepted by the contract', () => {
    for (const { tag, name } of localeChoices('es-ES')) {
      expect(name).not.toBe(tag);
      const profile = { name: 'Ana', locale: tag, timeZone: 'UTC' };
      expect(updateProfileSchema.safeParse(profile).success, tag).toBe(true);
    }
  });

  it('refuses what Intl cannot format with', () => {
    const profile = { name: 'Ana', locale: 'es-ES', timeZone: 'Europe/Madrid' };
    expect(updateProfileSchema.safeParse(profile).success).toBe(true);
    expect(updateProfileSchema.safeParse({ ...profile, locale: 'es_ES' }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ ...profile, timeZone: 'Mars/Base' }).success).toBe(
      false,
    );
  });
});
