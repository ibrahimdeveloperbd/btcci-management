import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, CheckCircle2, Download, Eye, FilePlus, IdCard, Mail, Pencil, ShieldCheck } from 'lucide-react';
import { invokeFn, publicUrl, rpc, signedUrl, supabase } from '../../lib/supabase';
import { bdt, fmtDate, fmtDateTime, titleCase } from '../../lib/format';
import { certificatePdf, invoicePdf, membershipCardPdf, receiptPdf } from '../../lib/documents';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, DL, ErrorBox, PageHeader, Select, Spinner, Tabs, usePrompt, useToast } from '../../components/ui';
import MemberForm from './MemberForm';
import { CreateInvoiceModal, RecordPaymentModal } from './billing';
import { invoiceTerms } from '../portal/Invoices';

export default function MemberDetail() {
  const { id } = useParams(); const { can } = useAuth(); const toast = useToast(); const ask = usePrompt(); const qc = useQueryClient();
  const [tab, setTab] = useState('overview'); const [editing, setEditing] = useState(false); const [invoicing, setInvoicing] = useState(false);
  const [paying, setPaying] = useState<Record<string, any> | null>(null); const [newStatus, setNewStatus] = useState('');
  const q = useQuery({ queryKey: ['member', id], queryFn: async () => { const { data, error } = await supabase.from('members').select('*, business_sectors(name_en)').eq('id', id!).single(); if (error) throw error; return data; } });
  const docs = useQuery({ queryKey: ['member-docs', id], enabled: tab === 'documents', queryFn: async () => (await supabase.from('member_documents').select('*').eq('member_id', id!).order('uploaded_at', { ascending: false })).data ?? [] });
  const changes = useQuery({ queryKey: ['member-changes', id], enabled: tab === 'documents', queryFn: async () => (await supabase.from('profile_change_requests').select('*').eq('member_id', id!).order('requested_at', { ascending: false })).data ?? [] });
  const invoices = useQuery({ queryKey: ['member-invoices', id], enabled: tab === 'billing' && can('invoices.view'), queryFn: async () => (await supabase.from('invoices').select('*').eq('member_id', id!).order('issue_date', { ascending: false })).data ?? [] });
  const payments = useQuery({ queryKey: ['member-payments', id], enabled: tab === 'billing' && can('payments.view'), queryFn: async () => (await supabase.from('payments').select('*, invoices(invoice_number), receipts(*)').eq('member_id', id!).order('payment_date', { ascending: false })).data ?? [] });
  const hist = useQuery({ queryKey: ['member-hist', id], enabled: tab === 'history', queryFn: async () => (await supabase.from('member_status_history').select('*').eq('member_id', id!).order('changed_at', { ascending: false })).data ?? [] });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['member', id] }); qc.invalidateQueries({ queryKey: ['members'] }); qc.invalidateQueries({ queryKey: [`member-docs`, id] }); qc.invalidateQueries({ queryKey: ['member-changes', id] }); qc.invalidateQueries({ queryKey: ['member-invoices', id] }); qc.invalidateQueries({ queryKey: ['member-payments', id] }); qc.invalidateQueries({ queryKey: ['member-hist', id] }); };
  const act = useMutation({ mutationFn: ({ fn, args }: { fn: string; args: Record<string, unknown> }) => rpc(fn, args), onSuccess: () => { toast.success('Done'); refresh(); }, onError: toast.error });
  const invite = useMutation({ mutationFn: () => invokeFn<{ message: string }>('invite-member', { member_id: id }), onSuccess: (r) => { toast.success(r.message ?? 'Invitation sent'); refresh(); }, onError: toast.error });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const m = q.data!;
  const docsReady = !!m.membership_number && m.status === 'active';
  return (
    <>
      <PageHeader title={m.company_name} subtitle={`${m.membership_number ?? 'No membership number yet'} · ${titleCase(m.category_code)} · ${m.full_name}`} actions={<>
        <Badge status={m.status} /><Badge status={m.verification_status}>Profile: {titleCase(m.verification_status)}</Badge>
        {can('members.edit') && <Button size="sm" variant="outline" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit</Button>}
        {m.status === 'pending_approval' && can('members.approve') && <Button size="sm" variant="gold" icon={<CheckCircle2 className="h-4 w-4" />} onClick={async () => { const r = await ask({ title: 'Approve member', message: 'Approval allocates the next membership number from the shared BTCCI series.', textLabel: 'Remarks', confirmLabel: 'Approve' }); if (r !== null) act.mutate({ fn: 'approve_member', args: { p_member: id, p_remarks: r || null } }); }}>Approve</Button>}
        {can('members.activate') && m.membership_number && m.email && <Button size="sm" variant="outline" icon={<Mail className="h-4 w-4" />} loading={invite.isPending} onClick={async () => { if (await ask({ title: m.user_id ? 'Re-send portal access e-mail?' : 'Send activation invitation?', message: `An e-mail will be sent to ${m.email} with a secure link to set a password. Passwords are never e-mailed.`, confirmLabel: 'Send' }) !== null) invite.mutate(); }}>{m.user_id ? 'Resend access' : 'Send activation'}</Button>}
      </>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'documents', label: 'Documents & Verification' }, { value: 'billing', label: 'Invoices & Payments' }, { value: 'history', label: 'History' }]} />

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card title="Membership"><DL items={[['Membership No.', m.membership_number], ['Category', titleCase(m.category_code)], ['Status', <Badge key="s" status={m.status} />], ['Member since', fmtDate(m.joined_on)], ['Valid until', fmtDate(m.valid_until)], ['Registration fee', m.registration_fee_paid ? 'Paid' : 'Not paid'], ['Portal account', m.user_id ? `Linked${m.activated_at ? ` · activated ${fmtDate(m.activated_at)}` : ' · not yet activated'}` : 'Not invited'], ['Public directory', m.show_in_directory ? 'Listed' : 'Hidden']]} /></Card>
            <Card title="Representative"><DL items={[['Name', m.full_name], ['Designation', m.designation], ['E-mail', m.email], ['Mobile', m.phone], ['NID', m.nid_number], ['Date of birth', fmtDate(m.date_of_birth)]]} /></Card>
            <Card title="Company"><DL items={[['Company', m.company_name], ['Company (Bangla)', m.company_name_bn], ['Address', m.company_address], ['Sector', m.business_sectors?.name_en], ['Nature of business', m.business_type], ['Trade licence', m.trade_license_no], ['TIN', m.tin_no], ['Website', m.website], ['Phone', m.company_phone], ['E-mail', m.company_email], ['About', m.company_description]]} /></Card>
            {m.internal_remarks && <Card title="Internal remarks"><p className="whitespace-pre-wrap text-sm">{m.internal_remarks}</p></Card>}
          </div>
          <div className="space-y-6">
            {m.logo_path && <Card title="Logo"><img src={publicUrl('member-public', m.logo_path)} alt="" className="max-h-32" /></Card>}
            {can('members.status') && m.status !== 'pending_approval' && (
              <Card title="Change membership status">
                <div className="flex gap-2"><Select value={newStatus} onChange={(e) => setNewStatus(e.target.value)}><option value="">Select…</option>{['active', 'inactive', 'suspended', 'left', 'archived'].filter((s) => s !== m.status).map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select>
                  <Button disabled={!newStatus} onClick={async () => { const r = await ask({ title: `Change status to ${titleCase(newStatus)}`, requireText: true, textLabel: 'Reason', danger: ['suspended', 'left', 'archived'].includes(newStatus) }); if (r) { act.mutate({ fn: 'change_member_status', args: { p_member: id, p_status: newStatus, p_remarks: r } }); setNewStatus(''); } }}>Apply</Button></div>
              </Card>
            )}
            <Card title="Member documents">
              <div className="space-y-2">
                <Button variant="outline" className="w-full" icon={<IdCard className="h-4 w-4" />} disabled={!docsReady} onClick={() => membershipCardPdf(m)}>Membership card</Button>
                <Button variant="outline" className="w-full" icon={<Award className="h-4 w-4" />} disabled={!docsReady} onClick={() => certificatePdf(m)}>Certificate</Button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'documents' && (
        <div className="space-y-6">
          <Card title="Profile verification" actions={can('members.verify') && <>
            <Button size="sm" variant="gold" icon={<ShieldCheck className="h-4 w-4" />} onClick={async () => { const r = await ask({ title: 'Mark profile as verified', textLabel: 'Remarks', confirmLabel: 'Verify' }); if (r !== null) act.mutate({ fn: 'set_verification_status', args: { p_member: id, p_status: 'verified', p_remarks: r || null } }); }}>Verify profile</Button>
            <Button size="sm" variant="danger" onClick={async () => { const r = await ask({ title: 'Reject profile', requireText: true, textLabel: 'What must the member correct?', danger: true, confirmLabel: 'Reject' }); if (r) act.mutate({ fn: 'set_verification_status', args: { p_member: id, p_status: 'rejected', p_remarks: r } }); }}>Reject</Button>
          </>}>
            <p className="text-sm">Current status: <Badge status={m.verification_status} />. Verification is independent of membership approval.</p>
          </Card>
          <Card title="Uploaded documents">
            <DataTable loading={docs.isLoading} rows={docs.data} empty="No documents uploaded." columns={[
              { key: 'doc_type', label: 'Type', render: (r) => titleCase(r.doc_type) }, { key: 'file_name', label: 'File' }, { key: 'uploaded_at', label: 'Uploaded', render: (r) => fmtDateTime(r.uploaded_at) },
              { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
              { key: 'a', label: '', render: (r) => <div className="flex gap-1">
                <Button size="sm" variant="ghost" aria-label="View" onClick={async () => { try { window.open(await signedUrl('member-documents', r.storage_path), '_blank', 'noopener'); } catch (e) { toast.error(e); } }}><Eye className="h-4 w-4" /></Button>
                {can('members.verify') && r.status === 'pending' && <>
                  <Button size="sm" variant="outline" onClick={() => act.mutate({ fn: 'review_member_document', args: { p_doc: r.id, p_status: 'verified' } })}>Verify</Button>
                  <Button size="sm" variant="ghost" onClick={async () => { const x = await ask({ title: 'Reject document', requireText: true, textLabel: 'Reason' }); if (x) act.mutate({ fn: 'review_member_document', args: { p_doc: r.id, p_status: 'rejected', p_remarks: x } }); }}>Reject</Button></>}
              </div> },
            ]} />
          </Card>
          <Card title="Profile change requests">
            <DataTable loading={changes.isLoading} rows={changes.data} empty="No change requests." columns={[
              { key: 'requested_at', label: 'Requested', render: (r) => fmtDateTime(r.requested_at) },
              { key: 'changes', label: 'Requested changes', render: (r) => <ul className="text-xs">{Object.entries(r.changes).map(([k, v]) => <li key={k}><strong>{titleCase(k)}:</strong> {String(m[k] ?? '—')} → {String(v)}</li>)}</ul> },
              { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
              { key: 'a', label: '', render: (r) => can('members.verify') && r.status === 'pending' && <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => act.mutate({ fn: 'review_profile_change', args: { p_req: r.id, p_approve: true } })}>Approve</Button>
                <Button size="sm" variant="ghost" onClick={async () => { const x = await ask({ title: 'Reject change', requireText: true, textLabel: 'Reason' }); if (x) act.mutate({ fn: 'review_profile_change', args: { p_req: r.id, p_approve: false, p_remarks: x } }); }}>Reject</Button></div> },
            ]} />
          </Card>
        </div>
      )}

      {tab === 'billing' && (
        <div className="space-y-6">
          <Card title="Invoices" actions={can('invoices.create') && m.membership_number && <Button size="sm" icon={<FilePlus className="h-4 w-4" />} onClick={() => setInvoicing(true)}>New invoice</Button>}>
            <DataTable loading={invoices.isLoading} rows={invoices.data} empty="No invoices." columns={[
              { key: 'invoice_number', label: 'Invoice' }, { key: 'issue_date', label: 'Issued', render: (r) => fmtDate(r.issue_date) }, { key: 'total_amount', label: 'Total', render: (r) => bdt(r.total_amount) },
              { key: 'paid_amount', label: 'Paid', render: (r) => bdt(r.paid_amount) }, { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
              { key: 'a', label: '', render: (r) => <div className="flex gap-1">
                <Button size="sm" variant="ghost" aria-label="PDF" onClick={async () => invoicePdf(r, await invoiceTerms())}><Download className="h-4 w-4" /></Button>
                {can('payments.record') && ['issued', 'partially_paid'].includes(r.status) && <Button size="sm" variant="gold" onClick={() => setPaying(r)}>Record payment</Button>}
                {can('invoices.cancel') && r.status === 'issued' && Number(r.paid_amount) === 0 && <Button size="sm" variant="ghost" onClick={async () => { const x = await ask({ title: 'Cancel invoice', requireText: true, textLabel: 'Reason', danger: true }); if (x) act.mutate({ fn: 'cancel_invoice', args: { p_invoice: r.id, p_reason: x } }); }}>Cancel</Button>}
              </div> },
            ]} />
          </Card>
          <Card title="Payments & receipts">
            <DataTable loading={payments.isLoading} rows={payments.data} empty="No payments." columns={[
              { key: 'payment_date', label: 'Date', render: (r) => fmtDate(r.payment_date) }, { key: 'inv', label: 'Invoice', render: (r) => r.invoices?.invoice_number },
              { key: 'amount', label: 'Amount', render: (r) => bdt(r.amount) }, { key: 'method', label: 'Method', render: (r) => titleCase(r.method) }, { key: 'reference_no', label: 'Reference' },
              { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
              { key: 'rc', label: 'Receipt', render: (r) => { const rc = Array.isArray(r.receipts) ? r.receipts[0] : r.receipts; return rc && <Button size="sm" variant="outline" onClick={() => receiptPdf(rc)}>{rc.receipt_number}</Button>; } },
            ]} />
          </Card>
        </div>
      )}

      {tab === 'history' && (
        <Card title="Status history">
          <DataTable loading={hist.isLoading} rows={hist.data} columns={[
            { key: 'changed_at', label: 'When', render: (r) => fmtDateTime(r.changed_at) }, { key: 'kind', label: 'Workflow', render: (r) => titleCase(r.kind) },
            { key: 'from_value', label: 'From', render: (r) => r.from_value ? <Badge status={r.from_value} /> : '—' }, { key: 'to_value', label: 'To', render: (r) => <Badge status={r.to_value} /> },
            { key: 'remarks', label: 'Remarks' },
          ]} />
        </Card>
      )}

      {editing && <MemberForm member={m} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); refresh(); }} />}
      {invoicing && <CreateInvoiceModal member={m} onClose={() => setInvoicing(false)} onDone={() => { setInvoicing(false); refresh(); }} />}
      {paying && <RecordPaymentModal invoice={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); refresh(); }} />}
    </>
  );
}
