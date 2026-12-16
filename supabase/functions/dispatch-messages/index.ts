// Outbox dispatcher: sends queued e-mails via Resend and SMS via BulkSmsBD.
// Triggered by the scheduler (x-cron-secret) every few minutes, or by staff with communications.send.
// Provider acceptance is recorded as 'accepted' — NOT 'delivered'.
import { adminClient, handler, isCron, json, requirePermission } from '../_shared/util.ts';

const RESEND_KEY = Deno.env.get('RESEND_API_KEY');
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') ?? 'BTCCI <no-reply@btcci.org.bd>';
const SMS_KEY = Deno.env.get('BULKSMSBD_API_KEY');
const SMS_SENDER = Deno.env.get('BULKSMSBD_SENDER_ID');
const MAX_ATTEMPTS = 5;

type Msg = { id: string; channel: 'email' | 'sms'; recipient: string; recipient_name: string | null; subject: string | null; body: string; attachments: { type: string; id: string }[] | null; attempts: number };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

async function receiptHtml(admin: ReturnType<typeof adminClient>, id: string) {
  const { data: r } = await admin.from('receipts').select('*').eq('id', id).maybeSingle();
  if (!r) return '';
  const s = r.snapshot as Record<string, any>;
  const row = (k: string, v: unknown) => `<tr><td style="padding:4px 12px 4px 0;color:#5C6F92">${k}</td><td style="padding:4px 0"><b>${esc(String(v ?? '—'))}</b></td></tr>`;
  return `<div style="margin-top:20px;border:1px solid #E1E6EF;border-top:3px solid #9B742C;padding:16px"><div style="font-size:16px;color:#18263D"><b>MONEY RECEIPT ${esc(r.receipt_number)}</b></div><table style="font-size:13px;margin-top:8px">
    ${row('Received from', s.member?.company)}${row('Membership No', s.member?.membership_number)}${row('Invoice', s.invoice_number)}${row('Amount', 'BDT ' + Number(r.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 }))}
    ${row('Method', String(s.method ?? '').replace('_', ' '))}${row('Reference', s.reference_no)}${row('Payment date', s.payment_date)}</table>
    <p style="font-size:11px;color:#8E9DB8">A PDF copy is available in the Member Portal under Payment History.</p></div>`;
}

function wrap(body: string, extra: string) {
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#18263D"><div style="background:#18263D;padding:16px 20px;border-bottom:3px solid #9B742C"><span style="color:#D6B472;font-size:20px;font-family:Georgia,serif"><b>BTCCI</b></span><div style="color:#BFC9DA;font-size:11px">Bangladesh Thai Chamber of Commerce &amp; Industry</div></div>
  <div style="padding:20px;font-size:14px;line-height:1.6">${esc(body).replace(/\n/g, '<br>')}${extra}</div></div>`;
}

async function sendEmail(m: Msg, admin: ReturnType<typeof adminClient>) {
  if (!RESEND_KEY) return { ok: false, error: 'RESEND_API_KEY not configured', retry: false };
  let extra = '';
  for (const a of m.attachments ?? []) if (a.type === 'receipt' && a.id) extra += await receiptHtml(admin, a.id);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': m.id },
    body: JSON.stringify({ from: EMAIL_FROM, to: [m.recipient], subject: m.subject ?? 'BTCCI', html: wrap(m.body, extra), text: m.body }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, providerId: body.id as string, response: body };
  return { ok: false, error: body.message ?? `HTTP ${res.status}`, response: body, retry: res.status >= 500 || res.status === 429 };
}

function normalisePhone(p: string) {
  const d = p.replace(/\D/g, '');
  if (/^01[3-9]\d{8}$/.test(d)) return '88' + d;
  if (/^8801[3-9]\d{8}$/.test(d)) return d;
  return null;
}

async function sendSms(m: Msg) {
  if (!SMS_KEY || !SMS_SENDER) return { ok: false, error: 'BulkSmsBD credentials not configured', retry: false };
  const number = normalisePhone(m.recipient);
  if (!number) return { ok: false, error: `Invalid Bangladeshi mobile number: ${m.recipient}`, retry: false };
  const form = new URLSearchParams({ api_key: SMS_KEY, type: 'text', number, senderid: SMS_SENDER, message: m.body });
  const res = await fetch('https://bulksmsbd.net/api/smsapi', { method: 'POST', body: form });
  const body = await res.json().catch(async () => ({ raw: await res.text().catch(() => '') }));
  // 202 = submitted successfully (not proof of delivery)
  if (Number(body.response_code) === 202) return { ok: true, providerId: String(body.message_id ?? ''), response: body };
  return { ok: false, error: body.error_message ?? body.success_message ?? `Code ${body.response_code ?? res.status}`, response: body, retry: res.status >= 500 };
}

Deno.serve(handler(async (req) => {
  if (!isCron(req)) await requirePermission(req, 'communications.send');
  const admin = adminClient();
  await admin.rpc('requeue_stale_messages');
  const { data: batch, error } = await admin.rpc('claim_outbox_batch', { p_limit: 50 });
  if (error) throw error;
  let accepted = 0, failed = 0;
  for (const m of (batch ?? []) as Msg[]) {
    let r: { ok: boolean; providerId?: string; response?: unknown; error?: string; retry?: boolean };
    try { r = m.channel === 'email' ? await sendEmail(m, admin) : await sendSms(m); } catch (e) { r = { ok: false, error: (e as Error).message, retry: true }; }
    if (r.ok) {
      accepted++;
      await admin.from('message_outbox').update({ status: 'accepted', provider: m.channel === 'email' ? 'resend' : 'bulksmsbd', provider_message_id: r.providerId ?? null, provider_response: r.response ?? null, sent_at: new Date().toISOString(), last_error: null }).eq('id', m.id);
    } else {
      failed++;
      const again = r.retry && m.attempts < MAX_ATTEMPTS;
      await admin.from('message_outbox').update({ status: again ? 'queued' : 'failed', last_error: r.error ?? 'Unknown error', provider_response: r.response ?? null,
        next_attempt_at: new Date(Date.now() + 2 ** m.attempts * 60_000).toISOString() }).eq('id', m.id);
    }
  }
  // Mark campaigns complete when nothing is left in flight
  await admin.rpc('complete_finished_campaigns');
  return json(req, { processed: (batch ?? []).length, accepted, failed });
}));
