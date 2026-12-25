'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Camera, CheckCircle2, Loader2, Route, Timer } from 'lucide-react';
import { api, tokenStorage } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { LangToggle } from '@/components/LangToggle';
import { Badge, Card, Field, Logo, btn, inputClass, priorityTone } from '@/components/ui';

const DEPARTMENTS = [
  { code: 'BBMP', name: 'Bruhat Bengaluru Mahanagara Palike', scope: 'Roads, potholes, streetlights, storm drains' },
  { code: 'BESCOM', name: 'Bangalore Electricity Supply Company', scope: 'Power cuts, exposed wiring, transformers' },
  { code: 'BWSSB', name: 'Water Supply and Sewerage Board', scope: 'Water leaks, supply, sewage overflow' },
  { code: 'BSWML', name: 'Solid Waste Management Limited', scope: 'Garbage, overflowing bins, illegal dumping' },
];

const STEPS = [
  {
    icon: Camera,
    title: 'Report in your own words',
    body: 'Describe the problem in Kannada, English or a mix, or record a voice note. Add a photo and your location.',
  },
  {
    icon: Route,
    title: 'Checked and sent to the right office',
    body: 'The photo is checked against your description, similar nearby reports are linked, and the complaint goes to the responsible department.',
  },
  {
    icon: Timer,
    title: 'Tracked until you confirm the fix',
    body: 'Every complaint has a deadline. The officer uploads proof of the repair, and the case closes only when you approve it.',
  },
];

const LANGUAGE: Record<string, string> = { kn: 'Kannada', 'kn-en': 'Kanglish', hi: 'Hindi', 'hi-en': 'Hinglish', en: 'English' };

export default function LandingPage() {
  const { t } = useLang();
  const [user, setUser] = useState<any>(null);
  const [text, setText] = useState('Nanna ward nalli garbage fully dump agide mathu smell barthide, please clear.');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUser(tokenStorage.getUserInfo());
    api.status(); // wakes the server while the visitor reads
  }, []);

  const analyse = async () => {
    if (text.trim().length < 6) return;
    setLoading(true);
    setError(null);
    try {
      setResult(await api.previewAI(text.trim()));
    } catch {
      setResult(null);
      setError('The preview service is unavailable right now. You can still sign in and file a complaint.');
    } finally {
      setLoading(false);
    }
  };

  const dashboardHref = user ? `/${String(user.role).toLowerCase()}/dashboard` : '/login';

  return (
    <div className="flex min-h-screen flex-col bg-white dark:bg-slate-950">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo subtitle={t('Karnataka')} />
          <nav className="flex items-center gap-1 sm:gap-2">
            <LangToggle />
            {user ? (
              <Link href={dashboardHref} className={btn.primary}>
                {t('Open dashboard')} <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link href="/login" className={`${btn.ghost} whitespace-nowrap px-2! sm:px-4!`}>{t('Sign in')}</Link>
                <Link href="/register" className={`${btn.primary} hidden! whitespace-nowrap sm:inline-flex!`}>{t('Create account')}</Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:py-24">
          <div>
            <p className="text-sm font-medium text-blue-600 dark:text-blue-400">{t('Civic grievance redressal for Bengaluru')}</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-5xl">
              {t('Report a civic problem. Follow it until it is fixed.')}
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-600 dark:text-slate-300">
              {t('Potholes, garbage, water leaks, power faults — report once with a photo, and your complaint is routed to the department responsible and tracked against a deadline.')}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={user ? dashboardHref : '/register'} className={`${btn.primary} px-5 py-2.5`}>
                {t('Report an issue')} <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/login" className={`${btn.secondary} px-5 py-2.5`}>{t('Officer & admin sign in')}</Link>
            </div>
          </div>

          {/* Live preview */}
          <Card className="p-5 shadow-sm sm:p-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t('See where a complaint would go')}</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t('Type a complaint in any mix of Kannada and English.')}</p>
            <textarea
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label={t('Sample complaint')}
              className={`${inputClass} mt-4 resize-none`}
            />
            <button onClick={analyse} disabled={loading || text.trim().length < 6} className={`${btn.secondary} mt-3 w-full`}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t(loading ? 'Analysing' : 'Preview routing')}
            </button>

            {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{t(error)}</p>}

            {result && (
              <div className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-800">
                {result.translated_text && result.detected_language !== 'en' && (
                  <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
                    <span className="text-slate-500 dark:text-slate-400">{t('Understood as:')} </span>
                    {result.translated_text}
                  </p>
                )}
                <dl className="grid grid-cols-2 gap-4">
                  <Field label={t('Department')}>{result.agency || result.predicted_department || '—'}</Field>
                  <Field label={t('Category')}>{t(result.predicted_category_name || result.category_name || result.subcategory || '—')}</Field>
                  <Field label={t('Language')}>{t(LANGUAGE[result.detected_language] || result.detected_language || '—')}</Field>
                  <Field label={t('Priority')}>
                    {result.predicted_priority
                      ? <Badge tone={priorityTone(result.predicted_priority)}>{t(result.predicted_priority)}</Badge>
                      : '—'}
                  </Field>
                </dl>
              </div>
            )}
          </Card>
        </section>

        {/* How it works */}
        <section className="border-y border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{t('How it works')}</h2>
            <ol className="mt-8 grid gap-8 md:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, body }, i) => (
                <li key={title}>
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
                      <Icon className="h-4.5 w-4.5" />
                    </span>
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400">{t('Step {n}', { n: i + 1 })}</span>
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">{t(title)}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t(body)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Departments */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{t('Connected departments')}</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('You do not need to know who is responsible. The system works it out.')}</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {DEPARTMENTS.map((d) => (
              <Card key={d.code} className="p-4">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{d.code}</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{t(d.name)}</p>
                <p className="mt-3 flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  {t(d.scope)}
                </p>
              </Card>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800">
        <div className="mx-auto max-w-6xl px-4 py-6 text-xs text-slate-500 dark:text-slate-400 sm:px-6">
          {t('CivicAI Karnataka — civic grievance management demonstration project.')}
        </div>
      </footer>
    </div>
  );
}
