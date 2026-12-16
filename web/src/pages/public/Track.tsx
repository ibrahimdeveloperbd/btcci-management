import { useState } from 'react';
import { rpc } from '../../lib/supabase';
import { fmtDateTime } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Badge, Button, ErrorBox, Field, Input } from '../../components/ui';
import { PageHero } from './Shared';

type R = { tracking_id: string; status: string; company_name: string; submitted_at: string; message?: string; history?: { status: string; at: string }[] };
export default function Track() {
  const { t } = useI18n();
  const [id, setId] = useState(''); const [email, setEmail] = useState('');
  const [res, setRes] = useState<R | null | undefined>(undefined); const [err, setErr] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try { setRes(await rpc<R | null>('track_application', { p_tracking: id, p_email: email })); } catch (x) { setErr(x); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHero title={t('track.title')} eyebrow="Membership" />
      <div className="container-page max-w-2xl py-12">
        <form onSubmit={go} className="card grid gap-4 p-6 sm:grid-cols-2">
          <Field label="Tracking ID" required><Input value={id} onChange={(e) => setId(e.target.value)} placeholder="APP-2026-00001" required /></Field>
          <Field label="E-mail used in application" required><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
          <div className="sm:col-span-2"><Button type="submit" loading={busy}>{t('common.search')}</Button></div>
        </form>
        {err != null && <div className="mt-4"><ErrorBox error={err} /></div>}
        {res === null && <div className="mt-6"><ErrorBox error="No application found for that tracking ID and e-mail combination." /></div>}
        {res && (
          <div className="card mt-6 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><div className="font-mono text-lg font-semibold">{res.tracking_id}</div><div className="text-sm text-navy-500">{res.company_name}</div></div><Badge status={res.status} /></div>
            {res.message && <div className="mt-4 rounded bg-amber-50 p-3 text-sm text-amber-900"><strong>Message from BTCCI:</strong> {res.message}</div>}
            <ol className="mt-6 space-y-3 border-l-2 border-gold-300 pl-5">
              {res.history?.map((h, i) => <li key={i} className="text-sm"><Badge status={h.status} /> <span className="ml-2 text-navy-400">{fmtDateTime(h.at)}</span></li>)}
            </ol>
          </div>
        )}
      </div>
    </>
  );
}
