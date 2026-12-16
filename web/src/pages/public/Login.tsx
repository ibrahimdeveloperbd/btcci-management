import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../i18n/I18n';
import { useAuth } from '../../auth/AuthProvider';
import { Button, ErrorBox, Field, Input, Notice } from '../../components/ui';
import { PageHero } from './Shared';

export function LoginForm({ staff }: { staff?: boolean }) {
  const { t } = useI18n(); const nav = useNavigate(); const loc = useLocation(); const { refresh } = useAuth();
  const [email, setEmail] = useState(''); const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [reset, setReset] = useState(false); const [sent, setSent] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    if (reset) {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/set-password` });
      setBusy(false); if (error) setErr(error.message); else setSent(true); return;
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
    setBusy(false);
    if (error) return setErr(error.message === 'Invalid login credentials' ? 'Incorrect e-mail or password.' : error.message);
    refresh();
    const from = (loc.state as { from?: string } | null)?.from;
    nav(from ?? (staff ? '/admin' : '/portal'), { replace: true });
  };
  return (
    <form onSubmit={submit} className="card space-y-4 p-8">
      <h2 className="text-2xl font-semibold">{reset ? 'Reset password' : staff ? t('login.staffTitle') : t('login.title')}</h2>
      {sent && <Notice>If an account exists for {email}, a reset link has been sent.</Notice>}
      <Field label={t('login.email')} required><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
      {!reset && <Field label={t('login.password')} required><Input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></Field>}
      {err && <ErrorBox error={err} />}
      <Button type="submit" className="w-full" loading={busy}>{reset ? 'Send reset link' : t('login.signIn')}</Button>
      <button type="button" onClick={() => { setReset(!reset); setSent(false); }} className="block w-full text-center text-sm text-gold-600 hover:underline">{reset ? '← Back to sign in' : t('login.forgot')}</button>
    </form>
  );
}

export default function Login() {
  const { session, member, isStaff } = useAuth(); const { t } = useI18n();
  if (session && member) return <Navigate to="/portal" replace />;
  if (session && isStaff) return <Navigate to="/admin" replace />;
  return (
    <>
      <PageHero title={t('login.title')} eyebrow={t('nav.portal')} />
      <div className="container-page grid max-w-5xl gap-10 py-12 md:grid-cols-2">
        <LoginForm />
        <div className="space-y-4 text-sm text-navy-600">
          <h3 className="font-serif text-2xl font-semibold text-navy-800">New member?</h3>
          <p>After your membership is approved, you will receive an activation e-mail to set your password. Then sign in here to access your dashboard, invoices, membership card and certificate.</p>
          <p>Not a member yet? <a href="/apply" className="text-gold-600 underline">Apply for membership</a>.</p>
        </div>
      </div>
    </>
  );
}
