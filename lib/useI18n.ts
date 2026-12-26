"use client";

import { useCallback, useSyncExternalStore } from "react";
import { detectLocale, LOCALE_KEY, translate, type Locale } from "./i18n";

const EVENT = "bhl-storage";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(EVENT, cb); };
}

function clientLocale(): Locale {
  let saved: string | null = null;
  try { saved = window.localStorage.getItem(LOCALE_KEY); } catch { /* private mode: fall back to the browser language */ }
  return detectLocale(saved, window.navigator.language);
}

/**
 * The current UI language. Hydration-safe: the server and the first client render both say English, then the real choice (saved, else the
 * browser's) is applied. Changing it updates every component and every open tab.
 */
export function useLocale(): [Locale, (next: Locale) => void] {
  const locale = useSyncExternalStore(subscribe, clientLocale, () => "en" as Locale);
  const set = useCallback((next: Locale) => {
    try { window.localStorage.setItem(LOCALE_KEY, next); } catch { /* unavailable: the event below still updates this page */ }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [locale, set];
}

/** `t("English text", { name })` in the current language. Anything without a Spanish entry stays English. */
export function useI18n() {
  const [locale, setLocale] = useLocale();
  const t = useCallback((text: string, vars?: Record<string, string | number>) => translate(locale, text, vars), [locale]);
  return { locale, setLocale, t };
}
