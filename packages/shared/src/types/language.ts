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

const sinhalaRomanized = new Set([
  'mata','mama','mage','oya','oyata','oyage','api','ape','me','meka','meke','meken','eka','gana','gena',
  'kohomada','koheda','kiyada','kiyadha','keeyada','kiyanna','kiyannako','puluwanda','puluwandha','puluwan',
  'one','ona','thiyenawa','tiyenawa','thiyanawada','tiyanawada','thiyeda','tiyeda','nadda','ne','hari',
  'istuti','bohoma','karanna','denna','dennako','balanna','balannako','ganna','salli','ganan','gaana','mudala',
  'mila','wisthara','visthara','monawada','monada','mokakda','mokada','walin','eken','singlish','ayubowan'
]);
const tamilRomanized = new Set([
  'enakku','ennoda','unga','ungal','intha','indha','athu','enna','eppadi','epdi','evvalavu','evalo','evvalo',
  'irukka','irukku','venum','vendum','sollunga','kudunga','kedaikkuma','kidaikkuma','theriyuma','nandri',
  'romba','vaanga','pannunga','seiya','vilai','thagaval','porul','orderu','tanglish','vanakkam'
]);
const strongSinhalaRomanized = new Set([
  'mata','mama','mage','oya','oyata','oyage','meka','meke','kohomada','koheda','kiyada','kiyadha','keeyada',
  'kiyanna','kiyannako','puluwanda','puluwandha','puluwan','thiyenawa','tiyenawa','thiyanawada','tiyanawada',
  'thiyeda','tiyeda','karanna','denna','dennako','balanna','balannako','ganna','wisthara','visthara',
  'monawada','monada','mokakda','singlish','ayubowan'
]);
const strongTamilRomanized = new Set([
  'enakku','ennoda','unga','ungal','intha','indha','eppadi','epdi','evvalavu','evalo','evvalo','irukka','irukku',
  'venum','vendum','sollunga','kudunga','kedaikkuma','kidaikkuma','theriyuma','vilai','thagaval','porul',
  'tanglish','vanakkam'
]);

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
  if (style === 'sinhala_romanized') return 'Reply in natural Sri Lankan Singlish (natural Romanized Sinhala code-switching using English letters, matching the customer style). Keep technical specifications, brand names, product titles, prices, currencies, and URLs in English (e.g., "128GB", "Rs. 245,000", "1-year warranty", "in stock") combined with natural Sinhala Romanized grammar, connectors, and conversational phrasing (e.g., "Me item eka stock thiyenawa", "Mila Rs. 245,000 wenawa", "Meke thiyenne..."). Answer the customer directly with the requested facts; do not ask an unneeded clarifying question when evidence is available. Do not answer in Sinhala script. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
  if (style === 'tamil_script') return 'Reply naturally in Tamil script. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
  if (style === 'tamil_romanized') return 'Reply in natural Sri Lankan Tanglish (natural Romanized Tamil code-switching using English letters, matching the customer style). Keep technical specifications, brand names, product titles, prices, currencies, and URLs in English (e.g., "128GB", "Rs. 245,000", "1-year warranty", "in stock") combined with natural Tamil Romanized grammar, connectors, and conversational phrasing (e.g., "Intha item stock irukku", "Vilai Rs. 245,000 aagum", "Idhula irukkum details..."). Answer the customer directly with the requested facts; do not ask an unneeded clarifying question when evidence is available. Do not answer in Tamil script. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
  return 'Reply naturally in English. Do not include phrases or translations in other languages. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.';
}

/**
 * Resolves the secondary mixing language dynamically based on the primary customer locale.
 * - In natural commercial code-switching, local languages (Sinhala, Tamil, etc.) pair with English as the commercial bridge language.
 * - When the customer speaks English, default is always pure English with NO secondary local language, until the customer uses their language.
 * - Prevents language clashes (never mixes a language with itself, and never mixes Sinhala into Tamil or vice-versa).
 */
export function resolveSecondaryLocale(input: {
  primaryLocale: string;
  configuredSecondary?: string | null;
  defaultLocale?: string | null;
  supportedLocales?: string[];
}): string | null {
  const primary = input.primaryLocale;
  const configured = input.configuredSecondary || null;
  const supported = input.supportedLocales || [];

  // When customer is speaking English, default is always English. Do not mix in local languages before the customer speaks them.
  if (primary === 'en') {
    return null;
  }

  // If customer is speaking a local language (Sinhala, Tamil, etc.), English is the universal commercial code-switching partner.
  if (primary.startsWith('si') || primary.startsWith('ta')) {
    if (supported.length === 0 || supported.includes('en')) {
      return 'en';
    }
  }

  // For any other language, return configured secondary if it differs from primary and is supported
  if (configured && configured !== primary && (supported.length === 0 || supported.includes(configured))) {
    return configured;
  }

  return null;
}

export function responseLanguageInstruction(input: {
  locale: string;
  mode?: AssistantLanguageMode;
  secondaryLocale?: string | null;
  mixIntensity?: AssistantLanguageMixIntensity;
}) {
  const base = languageInstruction(input.locale);
  if (input.mode !== 'mixed' || input.locale === 'en') return base;
  const secondaryLocale = resolveSecondaryLocale({
    primaryLocale: input.locale,
    configuredSecondary: input.secondaryLocale,
  });
  if (!secondaryLocale || secondaryLocale === input.locale) return base;
  const secondary = languageInstruction(secondaryLocale).replace(/^Reply (?:naturally )?(?:in )?/i, '').replace(/\.$/, '');
  const intensity = input.mixIntensity === 'strong'
    ? 'Use the secondary language frequently while keeping the response easy to understand.'
    : input.mixIntensity === 'balanced'
      ? 'Use a natural, balanced blend of both languages.'
      : 'Use the secondary language lightly for short, natural phrases where it improves warmth.';
  return `${base} Also blend in ${secondary}. ${intensity} Code-switch naturally; do not translate every sentence or force a fixed ratio. Keep legal, policy, price, stock, and safety details unambiguous. Preserve product names, SKUs, prices, currencies, URLs, and citation labels exactly as supplied.`;
}

export function detectRequestedLocale(message: string): CustomerLocale | null {
  const text = message.toLocaleLowerCase().normalize('NFKC');
  if (/\b(use|speak|reply|answer|talk|write|chat|kiyanna|katha\s*karanna|sollunga|pesunga)\b.{0,24}\b(english|ing?reesi|ingrisi)\b|\benglish\s*(language|please|pls|walin)\b/i.test(text)) return 'en';
  if (/\b(use|speak|reply|answer|talk|write|chat|kiyanna|katha\s*karanna)\b.{0,24}\b(singlish|romanized\s*sinhala)\b|\bsinglish\s*(language|bhashawa|please|pls|walin|eken)?\b|\b(singlish\s*walin|singlish\s*eken)\b|සිංග්ලිෂ්/i.test(text)) return 'si-Latn';
  if (/\b(use|speak|reply|answer|talk|write|chat|sollunga|pesunga)\b.{0,24}\b(tanglish|romanized\s*tamil)\b|\btanglish\s*(language|mozhi|please|pls|la)?\b|\b(tanglish\s*la)\b|டங்கிலிෂ්/i.test(text)) return 'ta-Latn';
  if (/\b(use|speak|reply|answer|talk|write|chat|kiyanna|katha\s*karanna)\b.{0,24}\b(sinhala|sinhalese)\b|\bsinhala\s*(language|bhashawa|please|pls|walin|eken)\b|සිංහලෙන්|සිංහල/i.test(text)) return 'si';
  if (/\b(use|speak|reply|answer|talk|write|chat|sollunga|pesunga)\b.{0,24}\b(tamil)\b|\btamil\s*(language|mozhi|please|pls|la)\b|தமிழ்/i.test(text)) return 'ta';
  if (/\b(english|singlish|tanglish|sinhala|tamil)\s*(language|bhashawa|mozhi)\b/i.test(text)) {
    if (/\benglish\b/i.test(text)) return 'en';
    if (/\bsinglish\b/i.test(text)) return 'si-Latn';
    if (/\btanglish\b/i.test(text)) return 'ta-Latn';
    if (/\bsinhala\b/i.test(text)) return 'si';
    return 'ta';
  }
  return null;
}
