/**
 * The ways of writing numbers and dates offered on the settings page. `Intl` can format with
 * hundreds and has no list of them, so this one is short and the stored value is always added.
 */
const LOCALES = [
  ...['de-CH', 'de-DE', 'en-GB', 'en-IE', 'en-IN', 'en-US', 'es-AR', 'es-CL', 'es-CO', 'es-ES'],
  ...['es-MX', 'es-PE', 'fr-CA', 'fr-FR', 'it-IT', 'ja-JP', 'nl-NL', 'pl-PL', 'pt-BR', 'pt-PT'],
  'sv-SE',
];

export function localeChoices(current: string): { tag: string; name: string }[] {
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  return [...new Set([...LOCALES, current])]
    .map((tag) => ({ tag, name: names.of(tag) ?? tag }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

export function timeZoneChoices(current: string): string[] {
  return [...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC', current])].sort();
}
