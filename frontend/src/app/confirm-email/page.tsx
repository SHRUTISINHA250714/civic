'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { AuthShell } from '@/components/AuthShell';
import { Notice, btn } from '@/components/ui';

export default function ConfirmEmailPage() {
  const { t } = useLang();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token') ?? '';
    api.confirmEmail(token)
      .then((reply) => setResult({ ok: true, text: reply.message }))
      .catch((err) => setResult({ ok: false, text: err.message }));
  }, []);

  return (
    <AuthShell title={t('Confirm your email')}>
      {result ? (
        <>
          <Notice tone={result.ok ? 'green' : 'amber'}>{t(result.text)}</Notice>
          <Link href="/citizen/dashboard" className={`${btn.primary} mt-4 w-full`}>{t('Open dashboard')}</Link>
        </>
      ) : (
        <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin" /> {t('Confirming your email')}
        </p>
      )}
    </AuthShell>
  );
}
