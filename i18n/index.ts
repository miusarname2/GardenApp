import { getLocales, useLocales } from 'expo-localization';
import { useCallback, useMemo } from 'react';
import { en } from './en';
import { es, type TranslationDictionary } from './es';

export type SupportedLocale = 'es' | 'en';

const DICTIONARIES: Record<SupportedLocale, TranslationDictionary> = {
  es,
  en,
};

function resolveLanguageCode(languageCode?: string | null): SupportedLocale {
  if (!languageCode) return 'es';
  const normalized = languageCode.toLowerCase();
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  if (normalized === 'es' || normalized.startsWith('es-')) return 'es';
  return 'es';
}

export function getDeviceLocale(): SupportedLocale {
  try {
    const locales = getLocales();
    if (locales.length > 0) {
      return resolveLanguageCode(locales[0].languageCode ?? locales[0].languageTag);
    }
  } catch {
    // Fallback to Intl below
  }

  try {
    const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
    return resolveLanguageCode(intlLocale);
  } catch {
    return 'es';
  }
}

function lookupPath(dictionary: TranslationDictionary, key: string): string {
  const parts = key.split('.');
  let current: unknown = dictionary;
  for (const part of parts) {
    if (typeof current !== 'object' || current === null || !(part in current)) {
      return key;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : key;
}

function formatTemplate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, token: string) =>
    token in params ? String(params[token]) : `{{${token}}}`,
  );
}

export function translate(
  locale: SupportedLocale,
  key: string,
  params?: Record<string, string | number>,
): string {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES.es;
  return formatTemplate(lookupPath(dict, key), params);
}

export function useTranslation() {
  const locales = useLocales();
  const locale = useMemo<SupportedLocale>(() => {
    const primary = locales[0];
    if (primary) {
      return resolveLanguageCode(primary.languageCode ?? primary.languageTag);
    }
    return getDeviceLocale();
  }, [locales]);

  const dictionary = DICTIONARIES[locale];

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale],
  );

  return {
    locale,
    t,
    strings: dictionary,
  };
}
