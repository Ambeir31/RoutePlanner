import nl from '../i18n/nl.json';
import en from '../i18n/en.json';
const dict = { nl, en } as const;
export type Key = keyof typeof nl;
export const tr = (lang: 'nl' | 'en', k: Key) => dict[lang][k] ?? k;
