import { store } from './store';

export type Lang = 'nl' | 'en';

/** Inline translation: t('Start ski day', 'Start skidag'). The app remounts when the language changes. */
export function t(en: string, nl: string): string {
  return lang() === 'nl' ? nl : en;
}

export function lang(): Lang {
  return store.get().settings.lang ?? 'nl';
}

/** Locale for dates and numbers. */
export const locale = () => (lang() === 'nl' ? 'nl-NL' : 'en-GB');

/** The speed unit: km/u in Dutch, km/h in English. */
export const kmh = () => t('km/h', 'km/u');
