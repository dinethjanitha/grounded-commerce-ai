import { z } from 'zod';

export const customerLocaleSchema = z.enum(['en', 'si', 'si-Latn', 'ta', 'ta-Latn']);
export type CustomerLocale = z.infer<typeof customerLocaleSchema>;
export type CustomerLanguageStyle = 'english' | 'sinhala_script' | 'sinhala_romanized' | 'tamil_script' | 'tamil_romanized';
export const assistantLanguageModeSchema = z.enum(['follow_customer', 'default_locale', 'mixed']);
export const assistantLanguageMixIntensitySchema = z.enum(['light', 'balanced', 'strong']);
export type AssistantLanguageMode = z.infer<typeof assistantLanguageModeSchema>;
export type AssistantLanguageMixIntensity = z.infer<typeof assistantLanguageMixIntensitySchema>;

export const customerLocaleOptions: ReadonlyArray<{ locale: CustomerLocale; label: string; language: 'en' | 'si' | 'ta'; style: CustomerLanguageStyle }> = [
  { locale: 'en', label: 'English', language: 'en', style: 'english' },
  { locale: 'si', label: 'Sinhala', language: 'si', style: 'sinhala_script' },
  { locale: 'si-Latn', label: 'Sinhala (English letters)', language: 'si', style: 'sinhala_romanized' },
  { locale: 'ta', label: 'Tamil', language: 'ta', style: 'tamil_script' },
  { locale: 'ta-Latn', label: 'Tamil (English letters)', language: 'ta', style: 'tamil_romanized' },
] as const;

const sinhalaRomanized = new Set(['mata','mama','mage','oya','oyata','oyage','api','ape','me','meka','eka','gana','gena','kohomada','koheda','kiyada','kiyanna','puluwanda','one','ona','thiyenawa','tiyenawa','nadda','ne','hari','istuti','bohoma','karanna','denna','balanna','ganna','salli','ganan','mudala']);
const tamilRomanized = new Set(['enakku','ennoda','unga','ungal','intha','indha','athu','enna','eppadi','evvalavu','irukka','irukku','venum','vendum','sollunga','kudunga','nandri','romba','vaanga','pannunga','seiya','vilai','thagaval','porul','orderu']);
const strongSinhalaRomanized = new Set(['mata','mama','mage','oya','oyata','oyage','meka','kohomada','koheda','kiyada','kiyanna','puluwanda','thiyenawa','tiyenawa','karanna','denna','balanna','ganna']);
const strongTamilRomanized = new Set(['enakku','ennoda','unga','ungal','intha','indha','eppadi','evvalavu','irukka','irukku','venum','vendum','sollunga','kudunga','vilai','thagaval','porul']);

function words(value: string) { return value.toLocaleLowerCase().normalize('NFKC').match(/[a-z]+/g) || []; }
function score(tokens: string[], vocabulary: Set<string>) { return tokens.reduce((total, token) => total + (vocabulary.has(token) ? 1 : 0), 0); }

export function localeLanguage(locale: string): 'en' | 'si' | 'ta' {
  const base = locale.toLocaleLowerCase().split('-')[0];
  return base === 'si' || base === 'ta' ? base : 'en';
}

export function localeStyle(locale: string): CustomerLanguageStyle {
  if (locale === 'si') return 'sinhala_script';
  if (locale.toLocaleLowerCase() === 'si-latn') return 'sinhala_romanized';
  if (locale === 'ta') return 'tamil_script';
  if (locale.toLocaleLowerCase() === 'ta-latn') return 'tamil_romanized';
  return 'english';
}

export function detectCustomerLocale(message: string, configuredLocale: string = 'en'): { locale: CustomerLocale; language: 'en' | 'si' | 'ta'; style: CustomerLanguageStyle; confidence: number; source: 'script' | 'romanized' | 'configured' } {
  const sinhalaCount = (message.match(/[\u0D80-\u0DFF]/g) || []).length;
  const tamilCount = (message.match(/[\u0B80-\u0BFF]/g) || []).length;
  if (sinhalaCount || tamilCount) {
    const locale: CustomerLocale = sinhalaCount >= tamilCount ? 'si' : 'ta';
    return { locale, language: locale, style: locale === 'si' ? 'sinhala_script' : 'tamil_script', confidence: Math.min(0.99, 0.75 + Math.max(sinhalaCount, tamilCount) / 20), source: 'script' };
  }
  const tokens = words(message); const sinhalaScore = score(tokens, sinhalaRomanized); const tamilScore = score(tokens, tamilRomanized);
  const sinhalaStrong = tokens.some((token) => strongSinhalaRomanized.has(token));
  const tamilStrong = tokens.some((token) => strongTamilRomanized.has(token));
  const romanizedSinhala = sinhalaScore >= 2 && sinhalaScore > tamilScore || sinhalaScore === 1 && sinhalaStrong && !tamilStrong;
  const romanizedTamil = tamilScore >= 2 && tamilScore > sinhalaScore || tamilScore === 1 && tamilStrong && !sinhalaStrong;
  if (romanizedSinhala || romanizedTamil) {
    const locale: CustomerLocale = romanizedSinhala ? 'si-Latn' : 'ta-Latn';
    const signalCount = Math.max(sinhalaScore, tamilScore);
    return { locale, language: localeLanguage(locale), style: localeStyle(locale), confidence: Math.min(0.94, signalCount === 1 ? 0.72 : 0.58 + signalCount * 0.09), source: 'romanized' };
  }
  const configured = customerLocaleSchema.safeParse(configuredLocale);
  const locale = configured.success ? configured.data : 'en';
  return { locale, language: localeLanguage(locale), style: localeStyle(locale), confidence: 0.5, source: 'configured' };
}

export function hasLanguageSignal(value: string, locale: string): boolean {
  const style = localeStyle(locale);
  if (style === 'english') return true;
  if (style === 'sinhala_script') return /[\u0D80-\u0DFF]/u.test(value);
  if (style === 'tamil_script') return /[\u0B80-\u0BFF]/u.test(value);
  const tokens = words(value);
  return style === 'sinhala_romanized' ? score(tokens, sinhalaRomanized) >= 1 : score(tokens, tamilRomanized) >= 1;
}

export function languageInstruction(locale: string) {
  const style = localeStyle(locale);
  if (style === 'sinhala_script') return 'Reply naturally in Sinhala script. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
  if (style === 'sinhala_romanized') return 'Reply in natural Romanized Sinhala using English letters, matching the customer style. Do not answer in Sinhala script. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
  if (style === 'tamil_script') return 'Reply naturally in Tamil script. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
  if (style === 'tamil_romanized') return 'Reply in natural Romanized Tamil using English letters, matching the customer style. Do not answer in Tamil script. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
  return 'Reply naturally in English. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
}

export function responseLanguageInstruction(input: {
  locale: string;
  mode?: AssistantLanguageMode;
  secondaryLocale?: string | null;
  mixIntensity?: AssistantLanguageMixIntensity;
}) {
  const base = languageInstruction(input.locale);
  if (input.mode !== 'mixed' || !input.secondaryLocale || input.secondaryLocale === input.locale) return base;
  const secondary = languageInstruction(input.secondaryLocale).replace(/^Reply (?:naturally )?/i, '').replace(/\.$/, '');
  const intensity = input.mixIntensity === 'strong'
    ? 'Use the secondary language frequently while keeping the response easy to understand.'
    : input.mixIntensity === 'balanced'
      ? 'Use a natural, balanced blend of both languages.'
      : 'Use the secondary language lightly for short, natural phrases where it improves warmth.';
  return `${base} Also blend in ${secondary}. ${intensity} Code-switch naturally; do not translate every sentence or force a fixed ratio. Keep legal, policy, price, stock, and safety details unambiguous. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.`;
}

export function detectRequestedLocale(message: string): CustomerLocale | null {
  const text = message.toLocaleLowerCase().normalize('NFKC');
  if (/\b(use|speak|reply|answer|talk|write)\b.{0,24}\b(english|ing?reesi|ingrisi)\b|\benglish\s*(language|please|pls)\b/.test(text)) return 'en';
  if (/\b(use|speak|reply|answer|talk|write)\b.{0,24}\b(sinhala|sinhalese)\b/.test(text)) return 'si';
  if (/\b(use|speak|reply|answer|talk|write)\b.{0,24}\b(tamil)\b/.test(text)) return 'ta';
  if (/\b(english|sinhala|tamil)\s*(language|bhashawa|mozhi)\b/.test(text)) {
    if (/\benglish\b/.test(text)) return 'en';
    if (/\bsinhala\b/.test(text)) return 'si';
    return 'ta';
  }
  return null;
}
