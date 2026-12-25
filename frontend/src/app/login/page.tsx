'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { toast } from 'sonner';
import { AuthShell, PasswordField, TextField } from '@/components/AuthShell';
import { Card, btn } from '@/components/ui';

// Seeded accounts, shown only when NEXT_PUBLIC_SHOW_DEMO_LOGINS=true (never in production).
const SHOW_DEMO = process.env.NEXT_PUBLIC_SHOW_DEMO_LOGINS === 'true';
const DEMO_ACCOUNTS = [
  { role: 'Citizen', email: 'citizen@gmail.com' },
  { role: 'Officer (BBMP)', email: 'officer.bbmp@civicai.gov.in' },
  { role: 'Administrator', email: 'admin@civicai.gov.in' },
];

export default function LoginPage() {
  const router = useRouter();
  const { t } = useLang();
  const [canReset, setCanReset] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('expired')) toast.info(t('Your session has ended. Please sign in again.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { api.status().then((s) => setCanReset(!!s.email)); }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error(t('Please enter email and password'));
      return;
    }

    setIsLoading(true);
    try {
      const formData = new FormData();
      formData.append('username', email); // OAuth2 password spec
      formData.append('password', password);

      const res = await api.login(formData);
      toast.success(t('Welcome back, {name}', { name: res.name }));
      router.push(`/${res.role.toLowerCase()}/dashboard`);
    } catch (err: any) {
      toast.error(t(err.message || 'Invalid credentials. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title={t('Sign in')}
      subtitle={<>{t('New here?')} <Link href="/register" className="font-medium text-blue-600 hover:underline dark:text-blue-400">{t('Create a citizen account')}</Link></>}
      footer={SHOW_DEMO && (
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Demo accounts: click to fill in the email</p>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {DEMO_ACCOUNTS.map((a) => (
              <li key={a.email}>
                <button
                  type="button"
                  onClick={() => setEmail(a.email)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 py-2 text-left text-sm hover:text-blue-600"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">{a.role}</span>
                  <span className="truncate text-xs text-slate-500 dark:text-slate-400">{a.email}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        <TextField
          id="email" label={t('Email')} type="email" required autoComplete="email"
          value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com"
        />
        <PasswordField
          id="password" label={t('Password')} required autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" disabled={isLoading} className={`${btn.primary} w-full py-2.5`}>
          {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
          {t('Sign in')}
        </button>
        {canReset && (
          <Link href="/forgot-password" className="block text-center text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">{t('Forgot your password?')}</Link>
        )}
      </form>
    </AuthShell>
  );
}
