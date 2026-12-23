import type { I18nDictionary, I18nKey, SupportedLocale } from '@lofi-citadel/shared-types';
import en from './locales/en.json';
import es from './locales/es.json';
import zh from './locales/zh.json';
import ko from './locales/ko.json';

export const LOCALE_DICTIONARIES: Record<SupportedLocale, I18nDictionary> = {
  en: en as I18nDictionary,
  es: es as I18nDictionary,
  zh: zh as I18nDictionary,
  ko: ko as I18nDictionary,
};

export const LOCALE_META: Record<SupportedLocale, { label: string; nativeLabel: string; flag: string }> = {
  en: { label: 'English', nativeLabel: 'English', flag: 'EN' },
  es: { label: 'Spanish', nativeLabel: 'Español', flag: 'ES' },
  zh: { label: 'Chinese', nativeLabel: '简体中文', flag: '中文' },
  ko: { label: 'Korean', nativeLabel: '한국어', flag: '한국어' },
};

export function translate(locale: SupportedLocale, key: I18nKey): string {
  const dict = LOCALE_DICTIONARIES[locale] ?? LOCALE_DICTIONARIES.en;
  return dict[key] ?? LOCALE_DICTIONARIES.en[key] ?? key;
}
