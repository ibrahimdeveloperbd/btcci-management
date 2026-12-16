import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, HelpCircle, Search, XCircle } from 'lucide-react';
import { rpc, signedUrl, supabase } from '../../lib/supabase';
import { fmtDate, fmtDateTime, titleCase } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DL, ErrorBox, PageHeader, Spinner, usePrompt, useToast } from '../../components/ui';

export default function ApplicationDetail() {
  const { id } = useParams(); const { can } = useAuth(); const toast = useToast(); const ask = usePrompt(); const qc = useQueryClient(); const nav = useNavigate();
  const q = useQuery({ queryKey: ['application', id], queryFn: async () => {
    const [a, docs, hist] = await Promise.all([
      supabase.from('membership_applications').select('*, business_sectors(name_en)').eq('id', id!).single(),
      supabase.from('application_documents').select('*').eq('application_id', id!),
      supabase.from('application_status_history').select('*').eq('application_id', id!).order('changed_at'),
    ]);
    if (a.error) throw a.error;
    return { a: a.data, docs: docs.data ?? [], hist: hist.data ?? [] };
  } });
  const dup = useQuery({ queryKey: ['app-dup', id], enabled: !!q.data, queryFn: async () =>
    (await supabase.from('members').select('id,membership_number,company_name,email,status').or(`company_name.ilike."${q.data!.a.company_name.replace(/[",()%\\]/g, ' ')}",email.eq."${q.data!.a.applicant_email.replace(/[",()\\]/g, '')}"`).limit(5)).data ?? [] });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['application', id] }); qc.invalidateQueries({ queryKey: ['applications'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); };
  const setStatus = useMutation({ mutationFn: (v: { s: string; r?: string }) => rpc('set_application_status', { p_app: id, p_status: v.s, p_remarks: v.r ?? null }), onSuccess: () => { toast.success('Status updated'); refresh(); }, onError: toast.error });
  const approve = useMutation({
    mutationFn: (v: { r: string; link?: string }) => rpc<{ member_id: string; membership_number: string }>('approve_application', { p_app: id, p_remarks: v.r || null, p_link_member: v.link ?? null }),
    onSuccess: (r) => { toast.success(`Approved — membership number ${r.membership_number}`); refresh(); nav(`/admin/members/${r.member_id}`); }, onError: toast.error,
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { a, docs, hist } = q.data!;
  const open = ['submitted', 'under_review', 'clarification_requested'].includes(a.status);
  return (
    <>
      <PageHeader title={a.company_name} subtitle={`${a.tracking_id} · ${titleCase(a.category_code)} membership`} actions={<>
        <Badge status={a.status} />
        {open && can('applications.review') && a.status !== 'under_review' && <Button size="sm" variant="outline" icon={<Search className="h-4 w-4" />} onClick={() => setStatus.mutate({ s: 'under_review' })}>Start review</Button>}
        {open && can('applications.review') && <Button size="sm" variant="outline" icon={<HelpCircle className="h-4 w-4" />} onClick={async () => { const r = await ask({ title: 'Request clarification', message: 'The applicant will see this message when tracking their application and receive an e-mail.', requireText: true, textLabel: 'Message to applicant' }); if (r) setStatus.mutate({ s: 'clarification_requested', r }); }}>Request clarification</Button>}
        {open && can('applications.approve') && <Button size="sm" variant="danger" icon={<XCircle className="h-4 w-4" />} onClick={async () => { const r = await ask({ title: 'Reject application', requireText: true, textLabel: 'Reason (shared with applicant)', danger: true, confirmLabel: 'Reject' }); if (r) setStatus.mutate({ s: 'rejected', r }); }}>Reject</Button>}
        {open && can('applications.approve') && <Button size="sm" variant="gold" icon={<CheckCircle2 className="h-4 w-4" />} loading={approve.isPending} onClick={async () => { const r = await ask({ title: 'Approve application', message: 'A member record will be created and the next membership number allocated. Profile/document verification remains a separate step.', textLabel: 'Remarks (optional)', confirmLabel: 'Approve' }); if (r !== null) approve.mutate({ r }); }}>Approve</Button>}
      </>} />
      {!!dup.data?.length && open && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Possible existing member:</strong>
          <ul className="mt-1">{dup.data.map((m) => <li key={m.id} className="flex items-center gap-2">{m.membership_number ?? 'No number'} · {m.company_name} · {m.email} <Badge status={m.status} />
            {can('applications.approve') && <Button size="sm" variant="outline" onClick={async () => { const r = await ask({ title: `Approve and link to ${m.company_name}?`, message: 'No new member record will be created; the existing record keeps or receives its number.', textLabel: 'Remarks', confirmLabel: 'Approve & link' }); if (r !== null) approve.mutate({ r, link: m.id }); }}>Approve & link</Button>}</li>)}</ul>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Applicant"><DL items={[['Name', a.applicant_name], ['Designation', a.applicant_designation], ['E-mail', a.applicant_email], ['Mobile', a.applicant_phone], ['NID', a.nid_number], ['Date of birth', fmtDate(a.date_of_birth)]]} /></Card>
          <Card title="Company"><DL items={[['Company', a.company_name], ['Address', a.company_address], ['Sector', a.business_sectors?.name_en], ['Nature of business', a.business_type], ['Trade licence', a.trade_license_no], ['TIN', a.tin_no], ['Phone', a.company_phone], ['E-mail', a.company_email], ['Website', a.website], ['Relationship with Thailand', a.thai_business_link], ['Applicant remarks', a.remarks]]} /></Card>
        </div>
        <div className="space-y-6">
          <Card title={`Documents (${docs.length})`}>
            {!docs.length ? <p className="text-sm text-navy-400">No documents uploaded.</p> : (
              <ul className="space-y-2 text-sm">{docs.map((d) => <li key={d.id} className="flex items-center justify-between gap-2"><span>{titleCase(d.doc_type)}<span className="block text-xs text-navy-400">{d.file_name}</span></span>
                <Button size="sm" variant="ghost" aria-label="View" onClick={async () => { try { window.open(await signedUrl('application-docs', d.storage_path), '_blank', 'noopener'); } catch (e) { toast.error(e); } }}><Eye className="h-4 w-4" /></Button></li>)}</ul>
            )}
          </Card>
          <Card title="History">
            <ol className="space-y-3 border-l-2 border-gold-300 pl-4 text-sm">{hist.map((h) => <li key={h.id}><Badge status={h.to_status} /><div className="text-xs text-navy-400">{fmtDateTime(h.changed_at)}</div>{h.remarks && <div className="text-navy-600">{h.remarks}</div>}</li>)}</ol>
            {a.review_remarks && <p className="mt-4 text-sm"><strong>Latest remarks:</strong> {a.review_remarks}</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
