'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { AuthShell, PasswordField, TextField } from '@/components/AuthShell';
import { btn } from '@/components/ui';

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email || !password) {
      toast.error('Please fill in all required fields');
      return;
    }
    if (password.length < 8) {
      toast.error('Please choose a password of at least 8 characters');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }

    setIsLoading(true);
    try {
      await api.register({ name, email, phone, password, role_name: 'Citizen' });
      toast.success('Account created. Please sign in.');
      router.push('/login');
    } catch (err: any) {
      toast.error(err.message || 'Could not create the account. The email may already be registered.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title="Create a citizen account"
      subtitle={<>Already registered? <Link href="/login" className="font-medium text-blue-600 hover:underline dark:text-blue-400">Sign in</Link></>}
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        <TextField id="name" label="Full name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField id="email" label="Email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <TextField id="phone" label="Mobile number" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} hint="Optional. Used only for updates on your complaints." />
        <PasswordField id="password" label="Password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordField id="confirmPassword" label="Confirm password" required autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
        <button type="submit" disabled={isLoading} className={`${btn.primary} w-full py-2.5`}>
          {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
          Create account
        </button>
      </form>
    </AuthShell>
  );
}
