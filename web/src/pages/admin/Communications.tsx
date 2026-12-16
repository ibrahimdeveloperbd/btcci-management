import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Send } from 'lucide-react';
import { invokeFn, rpc, supabase, unwrap } from '../../lib/supabase';
import { fmtDateTime, smsSegments } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { ResourceManager } from '../../components/crud/ResourceManager';
import { Badge, Button, Card, DataTable, Field, Input, Notice, PageHeader, Select, Tabs, Textarea, usePrompt, useToast } from '../../components/ui';

export default function Communications() {
  const { can } = useAuth(); const [tab, setTab] = useState(can('communications.send') ? 'compose' : 'log');
  return (
    <>
      <PageHeader title="SMS & E-mail" subtitle="Messages are delivered by server-side functions via Resend (e-mail) and BulkSmsBD (SMS)." />
      <Tabs value={tab} onChange={setTab} tabs={[...(can('communications.send') ? [{ value: 'compose', label: 'New campaign' }] : []), { value: 'campaigns', label: 'Campaigns' }, { value: 'log', label: 'Delivery log' }, ...(can('communications.templates') ? [{ value: 'templates', label: 'Templates' }] : [])]} />
      {tab === 'compose' && <Compose onDone={() => setTab('campaigns')} />}
      {tab === 'campaigns' && <Campaigns />}
      {tab === 'log' && <Log />}
      {tab === 'templates' && <ResourceManager config={{
        table: 'message_templates', title: 'Message templates', canDelete: false, order: { column: 'code', ascending: true },
        subtitle: 'Placeholders: {{name}}, {{tracking_id}}, {{membership_number}}, {{invoice_number}}, {{amount}}, {{due_date}}, {{receipt_number}}, {{valid_until}}, {{payment_date}}, {{status}}, {{remarks}}, {{org_name}}',
        fields: [
          { name: 'code', label: 'Event code', required: true }, { name: 'channel', label: 'Channel', type: 'select', required: true, options: [{ value: 'email', label: 'E-mail' }, { value: 'sms', label: 'SMS' }] },
          { name: 'name', label: 'Name', required: true }, { name: 'is_active', label: 'Active', type: 'boolean', default: true },
          { name: 'subject_en', label: 'Subject (English)', full: true }, { name: 'subject_bn', label: 'Subject (Bangla)', full: true },
          { name: 'body_en', label: 'Body (English)', type: 'textarea', required: true }, { name: 'body_bn', label: 'Body (Bangla)', type: 'textarea' },
        ],
        columns: [{ key: 'code', label: 'Event' }, { key: 'channel', label: 'Channel' }, { key: 'name', label: 'Name' }, { key: 'is_active', label: 'Active', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> }],
      }} />}
    </>
  );
}

function Compose({ onDone }: { onDone: () => void }) {
  const toast = useToast(); const ask = usePrompt(); const qc = useQueryClient();
  const [f, setF] = useState({ title: '', channel: 'sms', recipient_group: 'all', subject: '', body: '' });
  const groups = useQuery({ queryKey: ['recipient-groups'], queryFn: async () => (await supabase.from('recipient_groups').select('*').order('sort_order')).data ?? [] });
  const preview = useQuery({ queryKey: ['campaign-preview', f.recipient_group, f.channel, f.body], queryFn: () => rpc<{ total: number; reachable: number; segments_per_message?: number; estimated_segments?: number }>('preview_campaign', { p_group: f.recipient_group, p_channel: f.channel, p_body: f.body }) });
  const send = useMutation({
    mutationFn: async () => {
      if (!f.title.trim() || !f.body.trim() || (f.channel === 'email' && !f.subject.trim())) throw new Error('Title, message' + (f.channel === 'email' ? ' and subject' : '') + ' are required.');
      const c = (unwrap(await supabase.from('campaigns').insert({ ...f, subject: f.channel === 'email' ? f.subject : null }).select('id')) as { id: string }[])[0];
      const n = await rpc<number>('queue_campaign', { p_campaign: c.id });
      try { await invokeFn('dispatch-messages', {}); } catch { /* scheduled dispatcher will pick it up */ }
      return n;
    },
    onSuccess: (n) => { toast.success(`${n} message(s) queued.`); qc.invalidateQueries({ queryKey: ['campaigns'] }); onDone(); }, onError: toast.error,
  });
  const p = preview.data; const label = groups.data?.find((g) => g.code === f.recipient_group)?.label;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card title="Compose" className="lg:col-span-2">
        <form onSubmit={(e) => e.preventDefault()} className="grid gap-4 sm:grid-cols-2">
          <Field label="Campaign title (internal)" required className="sm:col-span-2"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Channel" required><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}><option value="sms">SMS</option><option value="email">E-mail</option></Select></Field>
          <Field label="Recipient group" required><Select value={f.recipient_group} onChange={(e) => setF({ ...f, recipient_group: e.target.value })}>{groups.data?.map((g) => <option key={g.code} value={g.code}>{g.label}</option>)}</Select></Field>
          {f.channel === 'email' && <Field label="Subject" required className="sm:col-span-2"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>}
          <Field label="Message" required className="sm:col-span-2" hint={f.channel === 'sms' ? `${[...f.body].length} characters · ${smsSegments(f.body)} segment(s) per SMS. Use {{name}} to personalise.` : 'Use {{name}} to personalise.'}>
            <Textarea rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          </Field>
        </form>
      </Card>
      <Card title="Preview & send">
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between"><dt>Group</dt><dd className="font-semibold">{label}</dd></div>
          <div className="flex justify-between"><dt>Members in group</dt><dd className="font-semibold">{p?.total ?? '…'}</dd></div>
          <div className="flex justify-between"><dt>With {f.channel === 'sms' ? 'phone' : 'e-mail'}</dt><dd className="font-semibold">{p?.reachable ?? '…'}</dd></div>
          {f.channel === 'sms' && <div className="flex justify-between"><dt>Estimated SMS segments</dt><dd className="font-semibold">{p?.estimated_segments ?? '…'}</dd></div>}
        </dl>
        {f.body && <div className="mt-4 whitespace-pre-wrap rounded bg-navy-50 p-3 text-sm">{f.body.replace(/\{\{name\}\}/g, 'Rahim Uddin')}</div>}
        <Button className="mt-4 w-full" variant="gold" icon={<Send className="h-4 w-4" />} loading={send.isPending} disabled={!p?.reachable}
          onClick={async () => { if (await ask({ title: `Send to ${p?.reachable} recipient(s)?`, message: `“${label}” via ${f.channel.toUpperCase()}. Each recipient receives the message once; it cannot be recalled.`, confirmLabel: 'Send' }) !== null) send.mutate(); }}>Send</Button>
        <div className="mt-3"><Notice>“Accepted by provider” means the gateway accepted the request — it is not proof of delivery.</Notice></div>
      </Card>
    </div>
  );
}

function Campaigns() {
  const q = useQuery({ queryKey: ['campaigns'], queryFn: async () => {
    const c = (await supabase.from('campaigns').select('*, recipient_groups(label)').order('created_at', { ascending: false }).limit(100)).data ?? [];
    const stats = (await supabase.from('message_outbox').select('campaign_id,status').in('campaign_id', c.map((x) => x.id))).data ?? [];
    return c.map((x) => ({ ...x, stats: stats.filter((s) => s.campaign_id === x.id).reduce<Record<string, number>>((a, s) => ({ ...a, [s.status]: (a[s.status] ?? 0) + 1 }), {}) }));
  } });
  return (
    <Card>
      <DataTable loading={q.isLoading} rows={q.data} columns={[
        { key: 'created_at', label: 'Created', render: (r) => fmtDateTime(r.created_at) }, { key: 'title', label: 'Title' }, { key: 'channel', label: 'Channel', render: (r) => r.channel.toUpperCase() },
        { key: 'g', label: 'Group', render: (r) => r.recipient_groups?.label }, { key: 'recipient_count', label: 'Recipients' },
        { key: 'stats', label: 'Delivery', render: (r) => <div className="flex flex-wrap gap-1">{Object.entries(r.stats as Record<string, number>).map(([k, v]) => <Badge key={k} status={k}>{`${k.replace('_', ' ')}: ${v}`}</Badge>)}</div> },
      ]} />
    </Card>
  );
}

function Log() {
  const { can } = useAuth(); const toast = useToast(); const qc = useQueryClient();
  const [status, setStatus] = useState(''); const [ch, setCh] = useState('');
  const q = useQuery({ queryKey: ['outbox', status, ch], queryFn: async () => {
    let qy = supabase.from('message_outbox').select('id,channel,template_code,recipient,recipient_name,subject,status,attempts,provider,provider_message_id,last_error,created_at,sent_at').order('created_at', { ascending: false }).limit(200);
    if (status) qy = qy.eq('status', status); if (ch) qy = qy.eq('channel', ch);
    return (await qy).data ?? [];
  } });
  const retry = useMutation({ mutationFn: async (id: string) => { await rpc('retry_message', { p_id: id }); try { await invokeFn('dispatch-messages', {}); } catch { /* scheduler */ } }, onSuccess: () => { toast.success('Re-queued'); qc.invalidateQueries({ queryKey: ['outbox'] }); }, onError: toast.error });
  const dispatch = useMutation({ mutationFn: () => invokeFn<{ processed: number }>('dispatch-messages', {}), onSuccess: (r) => { toast.success(`Dispatcher processed ${r.processed} message(s)`); qc.invalidateQueries({ queryKey: ['outbox'] }); }, onError: toast.error });
  return (
    <Card actions={can('communications.send') && <Button size="sm" variant="outline" loading={dispatch.isPending} onClick={() => dispatch.mutate()}>Process queue now</Button>}>
      <div className="mb-4 flex gap-2">
        <Select className="max-w-[12rem]" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{['queued', 'sending', 'accepted', 'delivered', 'failed', 'cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}</Select>
        <Select className="max-w-[10rem]" value={ch} onChange={(e) => setCh(e.target.value)}><option value="">All channels</option><option value="email">E-mail</option><option value="sms">SMS</option></Select>
      </div>
      <DataTable loading={q.isLoading} rows={q.data} columns={[
        { key: 'created_at', label: 'Queued', render: (r) => fmtDateTime(r.created_at) }, { key: 'channel', label: 'Ch.', render: (r) => r.channel.toUpperCase() },
        { key: 'recipient', label: 'Recipient', render: (r) => <>{r.recipient}<div className="text-xs text-navy-400">{r.recipient_name}</div></> },
        { key: 'template_code', label: 'Type', render: (r) => r.template_code ?? 'campaign' }, { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
        { key: 'attempts', label: 'Tries' }, { key: 'last_error', label: 'Provider info', render: (r) => <span className="text-xs">{r.last_error ?? r.provider_message_id ?? ''}</span> },
        { key: 'a', label: '', render: (r) => can('communications.send') && r.status === 'failed' && <Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => retry.mutate(r.id)}>Retry</Button> },
      ]} />
    </Card>
  );
}
