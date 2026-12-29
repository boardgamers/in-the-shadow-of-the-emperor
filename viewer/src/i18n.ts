import { resolveViewerAssetUrl } from './asset-url.js';
import { EN_MESSAGES, type MessageKey } from './locales/en.js';

export const SUPPORTED_LOCALES = [
  'en',
  'de',
  'fr',
  'pl',
  'ro',
  'el',
  'hi',
  'ru',
  'da',
  'pt-BR',
  'ko',
  'zh-TW',
  'zh-CN',
  'vi',
  'it',
  'nl',
  'fa',
  'es',
  'ms',
  'hu'
] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

const LOCALE_BY_LOWER = new Map<string, SupportedLocale>(
  SUPPORTED_LOCALES.map((locale) => [locale.toLowerCase(), locale])
);

const catalogCache = new Map<SupportedLocale, Record<string, string>>([
  ['en', EN_MESSAGES]
]);

const pendingLoads = new Map<SupportedLocale, Promise<Record<string, string> | null>>();

let currentLocale: SupportedLocale = 'en';
let requestSequence = 0;

export function resolveLocale(raw?: string | null): SupportedLocale {
  if (!raw || typeof raw !== 'string') return 'en';
  const normalized = raw.trim().replace(/_/g, '-');
  if (!normalized) return 'en';

  const lower = normalized.toLowerCase();
  const exact = LOCALE_BY_LOWER.get(lower);
  if (exact) return exact;

  // Regional / script fallbacks
  if (lower === 'pt' || lower.startsWith('pt-')) return 'pt-BR';
  if (lower === 'zh-hant' || lower.startsWith('zh-hant-') || lower === 'zh-hk' || lower === 'zh-mo') {
    return 'zh-TW';
  }
  if (lower === 'zh' || lower === 'zh-hans' || lower.startsWith('zh-hans-') || lower === 'zh-sg') {
    return 'zh-CN';
  }

  // Base-subtag stripping (e.g. fr-CA -> fr, de-AT -> de, es-MX -> es)
  const base = lower.split('-')[0];
  const baseMatch = LOCALE_BY_LOWER.get(base);
  if (baseMatch) return baseMatch;

  return 'en';
}

export function isRtlLocale(locale: SupportedLocale): boolean {
  return locale === 'fa';
}

export function getLocale(): SupportedLocale {
  return currentLocale;
}

export function applyLocaleAttributes(el: HTMLElement, locale: SupportedLocale = currentLocale): void {
  el.lang = locale;
  el.dir = isRtlLocale(locale) ? 'rtl' : 'ltr';
}

export function t(key: MessageKey | (string & {}), params?: Record<string, string | number>): string {
  const catalog = catalogCache.get(currentLocale);
  let template = catalog?.[key] ?? (EN_MESSAGES as Record<string, string>)[key] ?? key;
  if (!params) return template;
  for (const [name, value] of Object.entries(params)) {
    template = template.split(`{${name}}`).join(String(value));
  }
  return template;
}

async function fetchLocaleCatalog(locale: SupportedLocale): Promise<Record<string, string> | null> {
  const cached = catalogCache.get(locale);
  if (cached) return cached;

  const inflight = pendingLoads.get(locale);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      if (typeof fetch !== 'function') return null;
      const url = resolveViewerAssetUrl(`locales/${locale}.json`);
      const response = await fetch(url);
      if (!response.ok) return null;
      const parsed = (await response.json()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      const catalog: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string') catalog[k] = v;
      }
      catalogCache.set(locale, catalog);
      return catalog;
    } catch {
      return null;
    } finally {
      pendingLoads.delete(locale);
    }
  })();

  pendingLoads.set(locale, promise);
  return promise;
}

/**
 * Sets the active viewer locale. Switches synchronously if already cached
 * (including `'en'`), or loads `locales/<locale>.json` on demand and invokes
 * `onReady` once available.
 */
export function setLocale(
  rawLocale: string | null | undefined,
  onReady?: (locale: SupportedLocale) => void
): SupportedLocale {
  const target = resolveLocale(rawLocale);
  const seq = ++requestSequence;

  if (catalogCache.has(target)) {
    const changed = currentLocale !== target;
    currentLocale = target;
    if (changed) onReady?.(target);
    return target;
  }

  // Apply locale code immediately for lang/dir while loading catalog asynchronously
  currentLocale = target;
  onReady?.(target);

  void fetchLocaleCatalog(target).then((catalog) => {
    if (seq !== requestSequence) return;
    if (catalog) {
      currentLocale = target;
      onReady?.(target);
    } else {
      currentLocale = 'en';
      onReady?.('en');
    }
  });

  return target;
}

/**
 * Resolves and loads a locale catalog asynchronously before activating it.
 * Falls back to English if the locale JSON cannot be fetched.
 */
export async function loadLocale(rawLocale: string | null | undefined): Promise<SupportedLocale> {
  const target = resolveLocale(rawLocale);
  const seq = ++requestSequence;

  if (catalogCache.has(target)) {
    currentLocale = target;
    return target;
  }

  const catalog = await fetchLocaleCatalog(target);
  if (seq !== requestSequence) {
    return currentLocale;
  }
  currentLocale = catalog ? target : 'en';
  return currentLocale;
}

const ENGINE_PHASE_HEADERS: [string, MessageKey][] = [
  ['Phase I: Income', 'phase.phase_1_income.title'],
  ['Phase II: Aging', 'phase.phase_2_aging.title'],
  ['Phase III: Descendants', 'phase.phase_3_descendants.title'],
  ['Phase IV: Actions', 'phase.phase_4_actions.title'],
  ['Phase V: New Electors', 'phase.phase_5_new_electors.title'],
  ['Phase VI: Imperial Election', 'phase.phase_6_elect_emperor.title'],
  ['Phase VII: Emperor Action', 'phase.phase_7_emperor_action.title']
];

/**
 * Translates common engine chronicle headers and standard phrases when running
 * in a non-English locale, while preserving player usernames unchanged.
 */
export function localizeChronicleMessage(message: string): string {
  if (currentLocale === 'en') return message;

  let out = message;

  if (out === 'Setup complete. All players start with 7 thalers. Round 1 begins.') {
    return t('log.phrase.setupComplete');
  }
  if (out === 'Setup complete. Round 1 begins.') {
    return t('log.phrase.setupCompleteShort');
  }

  for (const [enTitle, key] of ENGINE_PHASE_HEADERS) {
    if (out.startsWith(enTitle)) {
      out = t(key) + out.slice(enTitle.length);
      break;
    }
  }

  out = out.replace(/^Round (\d+) begins\.$/, (_m, round) => t('log.phrase.roundBegins', { round }));
  out = out.replace(/^End of Round (\d+)\./, (_m, round) => t('log.phrase.endOfRound', { round }));
  out = out.replace(/^Game over after Round 5\./, () => t('log.phrase.gameOver'));
  out = out.replace(/cast a secret ballot\b/g, () => t('log.phrase.secretBallot'));
  out = out.replace(/passed the action phase\b/g, () => t('log.phrase.passedActionPhase'));
  out = out.replace(/dropped from the game\b/g, () => t('log.phrase.droppedFromGame'));

  return out;
}
