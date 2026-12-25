'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { toKannada } from '@/lib/kannada';

export type Lang = 'en' | 'kn';
const KEY = 'civic_lang';
const listeners = new Set<() => void>();
let chosen: Lang | null = null;

function read(): Lang {
  if (chosen === null) {
    try {
      chosen = localStorage.getItem(KEY) === 'kn' ? 'kn' : 'en';
    } catch {
      chosen = 'en';
    }
  }
  return chosen;
}

export function setLang(lang: Lang) {
  chosen = lang;
  try { localStorage.setItem(KEY, lang); } catch { /* kept until the page is closed */ }
  listeners.forEach((tell) => tell());
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
};

/** The officer and administrator pages are in English only. */
const isStaffPage = (path: string | null) => /^\/(officer|admin)(\/|$)/.test(path ?? '');

/** For dates: follows the chosen language, otherwise the browser's own setting. */
export function dateLocale(): string | undefined {
  return typeof window !== 'undefined' && read() === 'kn' && !isStaffPage(window.location.pathname) ? 'kn-IN' : undefined;
}

export type Translate = (text: string, values?: Record<string, string | number>) => string;

/** `t('Text', { n: 3 })` gives the text in the chosen language, with {n} filled in. */
export function useLang() {
  const staff = isStaffPage(usePathname());
  const stored = useSyncExternalStore(subscribe, read, () => 'en' as Lang);
  const lang: Lang = staff ? 'en' : stored;

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const t: Translate = useCallback((text, values) => {
    const wording = lang === 'kn' ? toKannada(text) : text;
    return values ? wording.replace(/\{(\w+)\}/g, (all, name) => String(values[name] ?? all)) : wording;
  }, [lang]);

  return { lang, t, canSwitch: !staff };
}
