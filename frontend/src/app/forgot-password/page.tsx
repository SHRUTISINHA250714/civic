'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { AuthShell, TextField } from '@/components/AuthShell';
import { Notice, btn } from '@/components/ui';

export default function ForgotPasswordPage() {
  const { t } = useLang();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setAnswer((await api.forgotPassword(email)).message);
    } catch (err: any) {
      toast.error(t(err.message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={t('Forgot your password?')}
      subtitle={t('Enter your email and we will send you a link to choose a new password.')}
    >
      {answer ? <Notice tone="green">{t(answer)}</Notice> : (
        <form className="space-y-4" onSubmit={submit}>
          <TextField id="email" label={t('Email')} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <button type="submit" disabled={busy} className={`${btn.primary} w-full py-2.5`}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} {t('Send the link')}
          </button>
        </form>
      )}
      <Link href="/login" className="mt-4 block text-center text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">{t('Back to sign in')}</Link>
    </AuthShell>
  );
}
