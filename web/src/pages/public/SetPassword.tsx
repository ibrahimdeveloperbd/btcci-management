import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { rpc, supabase } from '../../lib/supabase';
import { useAuth } from '../../auth/AuthProvider';
import { Button, ErrorBox, Field, Input, Notice } from '../../components/ui';

// Landing page for activation invitations and password-reset links (Supabase puts a session in the URL).
export default function SetPassword() {
  const { session, refresh } = useAuth(); const nav = useNavigate();
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const strong = pw.length >= 10 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!strong) return setErr('Use at least 10 characters with upper- and lower-case letters and a number.');
    if (pw !== pw2) return setErr('Passwords do not match.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) { setBusy(false); return setErr(error.message); }
    try { await rpc('mark_member_activated'); } catch { /* staff accounts have no member row */ }
    refresh(); setBusy(false); nav('/portal', { replace: true });
  };
  if (!session) return <div className="container-page max-w-md py-16"><Notice tone="warn">This link is invalid or has expired. Please request a new link from the login page.</Notice></div>;
  return (
    <div className="container-page max-w-md py-16">
      <form onSubmit={submit} className="card space-y-4 p-8">
        <h1 className="text-2xl font-semibold">Set your password</h1>
        <p className="text-sm text-navy-500">Signed in as {session.user.email}</p>
        <Field label="New password" required hint="10+ characters, upper & lower case, a number"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="Confirm password" required><Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
        {err && <ErrorBox error={err} />}
        <Button type="submit" className="w-full" loading={busy}>Save password</Button>
      </form>
    </div>
  );
}
