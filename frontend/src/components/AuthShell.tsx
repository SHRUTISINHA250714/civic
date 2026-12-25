'use client';

import { ReactNode, useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { LangToggle } from '@/components/LangToggle';
import { Card, Logo, inputClass, labelClass } from '@/components/ui';

/** Centered card layout shared by the sign-in and registration pages. */
export function AuthShell({
  title, subtitle, children, footer,
}: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const { t } = useLang();
  useEffect(() => { api.status(); }, []);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-12 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-between">
          <Logo subtitle={t('Karnataka')} />
          <LangToggle />
        </div>
        <Card className="p-6 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </Card>
        {footer && <div className="mt-4">{footer}</div>}
      </div>
    </div>
  );
}

export function TextField({
  id, label, hint, ...props
}: { id: string; label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <input id={id} {...props} className={inputClass} />
      {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

export function PasswordField({
  id, label, ...props
}: { id: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useLang();
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <div className="relative">
        <input id={id} {...props} type={show ? 'text' : 'password'} className={`${inputClass} pr-10`} />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={t(show ? 'Hide password' : 'Show password')}
          className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
