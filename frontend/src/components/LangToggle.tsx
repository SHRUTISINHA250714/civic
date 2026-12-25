'use client';

import { Languages } from 'lucide-react';
import { setLang, useLang } from '@/lib/i18n';

/** Switches the citizen pages between English and Kannada. `compact` shortens the label on phones. Hidden on staff pages. */
export function LangToggle({ compact = false }: { compact?: boolean }) {
  const { lang, canSwitch } = useLang();
  if (!canSwitch) return null;
  const next = lang === 'kn' ? 'en' : 'kn';
  return (
    <button
      type="button"
      onClick={() => setLang(next)}
      lang={next}
      aria-label={next === 'kn' ? 'ಕನ್ನಡದಲ್ಲಿ ನೋಡಿ' : 'View in English'}
      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
    >
      <Languages className="hidden h-4 w-4 sm:block" />
      {compact && <span className="sm:hidden">{next === 'kn' ? 'ಕ' : 'EN'}</span>}
      <span className={compact ? 'hidden sm:inline' : undefined}>{next === 'kn' ? 'ಕನ್ನಡ' : 'English'}</span>
    </button>
  );
}
