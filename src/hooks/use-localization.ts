"use client";

import { useState, useEffect } from 'react';
import englishTranslations from '@/lib/translations.json';

// Define the type for our translations based on the English JSON file keys
export type TranslationKey = keyof typeof englishTranslations;
type Translations = Record<TranslationKey, string>;

const I18N_CACHE_PREFIX = 'lonkind_i18n_v1_';

export function useLocalization() {
  // Never block initial paint with a spinner — English defaults are synchronously available.
  const [translations, setTranslations] = useState<Translations>(englishTranslations);
  const [isLoading, setIsLoading] = useState(false);
  const [language, setLanguage] = useState('en');

  useEffect(() => {
    let cancelled = false;
    async function fetchTranslations() {
      const browserLang = (navigator.language || 'en').split('-')[0].toLowerCase() || 'en';
      setLanguage(browserLang);

      if (browserLang === 'en') {
        return;
      }

      // 1. Instant hit from localStorage cache for non-English browsers
      try {
        const cached = window.localStorage.getItem(`${I18N_CACHE_PREFIX}${browserLang}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && typeof parsed === 'object' && !cancelled) {
            setTranslations({ ...englishTranslations, ...parsed } as Translations);
            return;
          }
        }
      } catch {
        // Ignore storage errors in private mode
      }

      // 2. Fetch in background without blocking the app shell
      try {
        const res = await fetch('/api/localization', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ languageCode: browserLang }),
        });
        const data = await res.json().catch(() => null);
        const translatedContent = (data?.translations || englishTranslations) as Record<string, string>;
        if (cancelled) return;
        const finalTranslations = { ...englishTranslations, ...translatedContent };
        setTranslations(finalTranslations as Translations);
        try {
          window.localStorage.setItem(
            `${I18N_CACHE_PREFIX}${browserLang}`,
            JSON.stringify(translatedContent)
          );
        } catch {
          // Ignore quota errors
        }
      } catch (error) {
        console.warn("Background translation skipped; using English defaults.", error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchTranslations();
    return () => {
      cancelled = true;
    };
  }, []);

  const t = (key: TranslationKey): string => {
    return translations[key] || englishTranslations[key];
  };

  return { t, isLoading, language };
}
