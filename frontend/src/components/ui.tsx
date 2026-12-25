'use client';

/**
 * CivicAI shared UI kit.
 *
 * One calm visual language for all three portals:
 *  - white surfaces on a soft slate canvas, a single blue accent
 *  - colour is reserved for meaning (status, priority, SLA risk)
 *  - body text never below 12px; no emoji, gradients or pulsing decorations
 */

import { ReactNode, useEffect } from 'react';
import Link from 'next/link';
import { Building2, ChevronDown, LogOut, X } from 'lucide-react';
import { getDirectStaticUrl, getMediaUrl } from '@/lib/api';
import { dateLocale, useLang } from '@/lib/i18n';
import { LangToggle } from '@/components/LangToggle';
import { NotificationBell } from '@/components/NotificationBell';

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

// ── Tones ───────────────────────────────────────────────────────────────────
export type Tone = 'neutral' | 'blue' | 'green' | 'amber' | 'red' | 'violet';

const TONE_SOFT: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  blue: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  red: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  violet: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
};

const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-slate-900 dark:text-white',
  blue: 'text-blue-600 dark:text-blue-400',
  green: 'text-emerald-600 dark:text-emerald-400',
  amber: 'text-amber-600 dark:text-amber-400',
  red: 'text-red-600 dark:text-red-400',
  violet: 'text-violet-600 dark:text-violet-400',
};

const TONE_BORDER: Record<Tone, string> = {
  neutral: 'border-slate-200 dark:border-slate-800',
  blue: 'border-blue-200 dark:border-blue-900',
  green: 'border-emerald-200 dark:border-emerald-900',
  amber: 'border-amber-200 dark:border-amber-900',
  red: 'border-red-200 dark:border-red-900',
  violet: 'border-violet-200 dark:border-violet-900',
};

export function statusTone(status?: string): Tone {
  switch (status) {
    case 'Resolved': return 'green';
    case 'Closed': return 'neutral';
    case 'In Progress': return 'violet';
    case 'Accepted': return 'blue';
    case 'Reopened': return 'red';
    default: return 'blue';
  }
}

export function priorityTone(priority?: string): Tone {
  switch (priority) {
    case 'Critical': return 'red';
    case 'High': return 'amber';
    case 'Medium': return 'blue';
    default: return 'neutral';
  }
}

// ── Brand & header ──────────────────────────────────────────────────────────
export function Logo({ subtitle, compact = false }: { subtitle?: string; compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
        <Building2 className="h-5 w-5" />
      </span>
      <span className={cx('leading-tight', compact && 'max-[430px]:hidden')}>
        <span className="block text-base font-semibold tracking-tight text-slate-900 dark:text-white">CivicAI</span>
        {subtitle && <span className="block text-xs text-slate-500 dark:text-slate-400">{subtitle}</span>}
      </span>
    </Link>
  );
}

export function AppHeader({
  portal, userName, onLogout, onOpenComplaint, children,
}: { portal: string; userName?: string; onLogout: () => void; onOpenComplaint?: (id: number) => void; children?: ReactNode }) {
  const { t } = useLang();
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 md:px-6">
        <Logo subtitle={t(portal)} compact />
        <div className="flex items-center gap-2 sm:gap-3">
          {children}
          <LangToggle compact />
          {userName && <NotificationBell onOpenComplaint={onOpenComplaint} />}
          {userName && (
            <span className="hidden text-sm text-slate-600 dark:text-slate-300 md:block">{userName}</span>
          )}
          <button
            onClick={onLogout}
            aria-label={t('Sign out')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">{t('Sign out')}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

// ── Surfaces ────────────────────────────────────────────────────────────────
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900', className)}>
      {children}
    </div>
  );
}

export function SectionTitle({ children, action, hint }: { children: ReactNode; action?: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">{children}</h2>
        {hint && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function StatCard({
  label, value, tone = 'neutral', hint,
}: { label: string; value: ReactNode; tone?: Tone; hint?: ReactNode }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className={cx('mt-1 text-2xl font-semibold tabular-nums', TONE_TEXT[tone])}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </Card>
  );
}

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', TONE_SOFT[tone], className)}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useLang();
  return <Badge tone={statusTone(status)}>{t(status)}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const { t } = useLang();
  return <Badge tone={priorityTone(priority)}>{t(priority)}</Badge>;
}

/** Inline notice. Use sparingly: one per situation, never stacked for decoration. */
export function Notice({
  tone = 'blue', title, children, icon, action,
}: { tone?: Tone; title?: ReactNode; children?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className={cx('flex flex-wrap items-start gap-3 rounded-lg border px-3.5 py-3 text-sm sm:flex-nowrap', TONE_SOFT[tone], TONE_BORDER[tone])}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx('text-sm leading-relaxed opacity-90', title ? 'mt-0.5' : '')}>{children}</div>}
      </div>
      {action && <div className="w-full shrink-0 sm:w-auto">{action}</div>}
    </div>
  );
}

/** Collapsible section for secondary / technical detail. */
export function Disclosure({
  title, summary, children, defaultOpen = false,
}: { title: ReactNode; summary?: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group rounded-lg border border-slate-200 dark:border-slate-800">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <span className="flex items-center gap-2 text-xs font-normal text-slate-500 dark:text-slate-400">
          {summary}
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="border-t border-slate-200 px-3.5 py-3 dark:border-slate-800">{children}</div>
    </details>
  );
}

export function Tabs<T extends string>({
  tabs, value, onChange,
}: { tabs: Array<{ id: T; label: string; count?: number }>; value: T; onChange: (id: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            '-mb-px cursor-pointer whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition',
            value === t.id
              ? 'border-blue-600 text-blue-700 dark:text-blue-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
          )}
        >
          {t.label}
          {typeof t.count === 'number' && (
            <span className="ml-1.5 text-xs tabular-nums text-slate-400">{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 text-slate-300 dark:text-slate-600">{icon}</div>}
      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{title}</p>
      {hint && <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Label / value row for detail panels. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-slate-900 dark:text-slate-100">{children}</dd>
    </div>
  );
}

// ── Buttons & inputs ────────────────────────────────────────────────────────
const BTN_BASE =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50';

export const btn = {
  primary: cx(BTN_BASE, 'bg-blue-600 text-white hover:bg-blue-700'),
  secondary: cx(BTN_BASE, 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'),
  success: cx(BTN_BASE, 'bg-emerald-600 text-white hover:bg-emerald-700'),
  danger: cx(BTN_BASE, 'border border-red-300 bg-white text-red-700 hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40'),
  ghost: cx(BTN_BASE, 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'),
};

export const inputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white';

export const labelClass = 'mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200';

// ── SLA meter ───────────────────────────────────────────────────────────────
/**
 * One line of SLA truth: state, time remaining, and a thin progress bar.
 * `compact` drops the bar caption for use inside list rows.
 */
export function SlaMeter({ sla, status, compact = false }: { sla: any; status?: string; compact?: boolean }) {
  const { t } = useLang();
  if (!sla) return null;
  const done = status === 'Resolved' || status === 'Closed';
  const breached = sla.is_breached || sla.sla_status === 'Breached';

  if (done) {
    const within = (sla.resolution_sla_status || (breached ? 'Breached SLA' : 'Resolved within SLA')) === 'Resolved within SLA';
    return (
      <p className={cx('text-xs font-medium', within ? TONE_TEXT.green : TONE_TEXT.red)}>
        {t(within ? 'Resolved within SLA' : 'Resolved after SLA deadline')}
      </p>
    );
  }

  const warning = sla.sla_status === 'Warning';
  const tone: Tone = breached ? 'red' : warning ? 'amber' : 'green';
  const pct = Math.min(sla.pct_elapsed || 0, 100);
  const label = breached ? 'SLA breached' : warning ? 'SLA at risk' : 'On track';
  const bar = breached ? 'bg-red-500' : warning ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className={cx('font-medium', TONE_TEXT[tone])}>{t(label)}</span>
        {sla.time_remaining_str && <span className="truncate text-slate-500 dark:text-slate-400">{t(sla.time_remaining_str)}</span>}
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={cx('h-full rounded-full transition-all', bar)} style={{ width: `${pct}%` }} />
      </div>
      {!compact && sla.sla_duration_str && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('Target {time}', { time: t(sla.sla_duration_str) })}
          {sla.sla_deadline && ` · ${t('due {date}', { date: formatDateTime(sla.sla_deadline) })}`}
        </p>
      )}
    </div>
  );
}

// ── Evidence summary ────────────────────────────────────────────────────────
const DECISION: Record<string, { label: string; tone: Tone }> = {
  VERIFIED: { label: 'Evidence verified', tone: 'green' },
  PARTIALLY_VERIFIED: { label: 'Partially verified', tone: 'blue' },
  MANUAL_REVIEW: { label: 'Under manual review', tone: 'amber' },
  SUSPICIOUS: { label: 'Flagged as suspicious', tone: 'red' },
  REJECTED: { label: 'Evidence rejected', tone: 'red' },
};

/** A single badge that summarises the whole evidence pipeline outcome. */
export function EvidenceBadge({ check }: { check: any }) {
  const { t } = useLang();
  if (!check) return null;
  const d = DECISION[check.verification_decision] || DECISION.MANUAL_REVIEW;
  return <Badge tone={d.tone}>{t(d.label)}</Badge>;
}

export function evidenceDecision(check: any) {
  return DECISION[check?.verification_decision] || DECISION.MANUAL_REVIEW;
}

// ── Media ───────────────────────────────────────────────────────────────────
/** Image served by the backend, with automatic fallback to the static path. */
export function Photo({
  url, alt, className, onClick,
}: { url?: string | null; alt: string; className?: string; onClick?: () => void }) {
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={getMediaUrl(url)}
      alt={alt}
      onClick={onClick}
      className={cx(onClick && 'cursor-zoom-in', className)}
      onError={(e) => {
        const el = e.currentTarget;
        if (!el.dataset.tried) {
          el.dataset.tried = '1';
          el.src = getDirectStaticUrl(url);
        }
      }}
    />
  );
}

export function Modal({
  open, onClose, title, subtitle, children, footer, size = 'md',
}: {
  open: boolean; onClose: () => void; title: string; subtitle?: ReactNode;
  children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg';
}) {
  const { t } = useLang();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const width = size === 'sm' ? 'max-w-md' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg';
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={cx('flex max-h-[92vh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl', width)}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label={t('Close')} className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">{footer}</div>}
      </div>
    </div>
  );
}

export function Lightbox({ image, onClose }: { image: { url: string; title: string; subtitle?: string } | null; onClose: () => void }) {
  const { t } = useLang();
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [image, onClose]);

  if (!image) return null;
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950/90 p-4" onClick={onClose}>
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between pb-3 text-white">
        <div>
          <p className="text-sm font-medium">{image.title}</p>
          {image.subtitle && <p className="text-xs text-slate-400">{image.subtitle}</p>}
        </div>
        <button onClick={onClose} aria-label={t('Close')} className="cursor-pointer rounded-lg p-2 text-slate-300 hover:bg-white/10">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center" onClick={(e) => e.stopPropagation()}>
        <Photo url={image.url} alt={image.title} className="max-h-full max-w-full rounded-lg object-contain" />
      </div>
    </div>
  );
}

/** Before / after photo pair used wherever a resolution is shown. */
export function BeforeAfter({
  before, after, onOpen,
}: { before?: string | null; after?: string | null; onOpen: (img: { url: string; title: string }) => void }) {
  const { t } = useLang();
  const cell = (url: string | null | undefined, label: string, empty: string) => (
    <figure className="min-w-0">
      <figcaption className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">{label}</figcaption>
      {url ? (
        <Photo
          url={url}
          alt={label}
          onClick={() => onOpen({ url, title: label })}
          className="aspect-video w-full rounded-lg border border-slate-200 bg-slate-100 object-cover dark:border-slate-800 dark:bg-slate-800"
        />
      ) : (
        <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-slate-300 px-3 text-center text-xs text-slate-500 dark:border-slate-700">
          {empty}
        </div>
      )}
    </figure>
  );
  return (
    <div className="grid grid-cols-2 gap-3">
      {cell(before, t('Before — reported'), t('No photo submitted'))}
      {cell(after, t('After — officer’s work'), t('No proof photo attached'))}
    </div>
  );
}

/** The API sends UTC times without a zone; without this they would be read as local time. */
export function parseDate(value: string) {
  return new Date(/Z$|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English', kn: 'Kannada', 'kn-en': 'Kanglish', hi: 'Hindi', 'hi-en': 'Hinglish', ta: 'Tamil', te: 'Telugu',
  ml: 'Malayalam', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati', pa: 'Punjabi', ur: 'Urdu', or: 'Odia',
};

export function languageName(code?: string | null) {
  return code ? LANGUAGE_NAMES[code] || code : '';
}

export function formatDate(value?: string | null) {
  if (!value) return '';
  return parseDate(value).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value?: string | null) {
  if (!value) return '';
  return parseDate(value).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function LoadMore({ list }: { list: { hasMore: boolean; loading: boolean; loadMore: () => void; items: any[]; total: number } }) {
  const { t } = useLang();
  if (!list.hasMore) return null;
  return (
    <div className="border-t border-slate-100 p-3 text-center dark:border-slate-800">
      <button onClick={list.loadMore} disabled={list.loading} className={btn.ghost}>
        {list.loading ? t('Loading') : t('Show more ({shown} of {total})', { shown: list.items.length, total: list.total })}
      </button>
    </div>
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="animate-pulse space-y-2 px-4 py-4">
          <div className="h-3.5 w-2/5 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-3 w-4/5 rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-3 w-3/5 rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      ))}
    </div>
  );
}
