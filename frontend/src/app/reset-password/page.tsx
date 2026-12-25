'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { AuthShell, PasswordField } from '@/components/AuthShell';
import { btn } from '@/components/ui';

export default function ResetPasswordPage() {
  const router = useRouter();
  const { t } = useLang();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { toast.error(t('Please choose a password of at least 8 characters')); return; }
    if (password !== again) { toast.error(t('Passwords do not match')); return; }
    setBusy(true);
    try {
      const token = new URLSearchParams(window.location.search).get('token') ?? '';
      toast.success(t((await api.resetPassword(token, password)).message));
      router.push('/login');
    } catch (err: any) {
      toast.error(t(err.message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t('Choose a new password')}>
      <form className="space-y-4" onSubmit={submit}>
        <PasswordField id="password" label={t('New password')} required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordField id="again" label={t('Confirm password')} required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        <button type="submit" disabled={busy} className={`${btn.primary} w-full py-2.5`}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} {t('Save the new password')}
        </button>
      </form>
    </AuthShell>
  );
}
