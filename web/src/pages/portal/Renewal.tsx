import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { rpc, supabase } from '../../lib/supabase';
import { bdt, coverageAfterPayment, fmtDate } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Card, Notice, PageHeader, Select, useToast } from '../../components/ui';
import { useNavigate } from 'react-router-dom';

export default function Renewal() {
  const { member } = useAuth(); const toast = useToast(); const nav = useNavigate();
  const [years, setYears] = useState(1);
  const fee = useQuery({ queryKey: ['renewal-fee', member?.category_code], queryFn: async () => {
    const today = new Date().toISOString().slice(0, 10);
    const { data } = await supabase.from('fee_schedules').select('*').eq('fee_type', 'renewal').eq('is_active', true).lte('effective_from', today).order('effective_from', { ascending: false });
    const rows = (data ?? []).filter((f) => (!f.effective_to || f.effective_to >= today) && (!f.category_code || f.category_code === member?.category_code));
    return Number((rows.find((r) => r.category_code) ?? rows[0])?.amount ?? 0);
  } });
  const open = useQuery({ queryKey: ['my-open-renewal'], queryFn: async () => (await supabase.from('invoices').select('id,invoice_number').in('status', ['issued', 'partially_paid']).in('source', ['renewal_member', 'renewal_auto'])).data ?? [] });
  const req = useMutation({ mutationFn: () => rpc('request_renewal_invoice', { p_years: years }), onSuccess: () => { toast.success('Renewal invoice created'); nav('/portal/invoices'); }, onError: toast.error });
  if (!member) return null;
  if (member.category_code === 'honorary') return <><PageHeader title="Renewal" /><Notice>Honorary membership does not require renewal.</Notice></>;
  const cov = coverageAfterPayment(member.valid_until, years);
  return (
    <>
      <PageHeader title="Membership Renewal" subtitle="The membership year runs 1 January – 31 December. Paying several years in advance extends your validity accordingly." />
      {!!open.data?.length && <div className="mb-4"><Notice tone="warn">You already have an unpaid renewal invoice ({open.data.map((o) => o.invoice_number).join(', ')}). Please settle it first.</Notice></div>}
      <Card title="Request a renewal invoice" className="max-w-xl">
        <div className="space-y-4">
          <div className="text-sm">Current validity: <strong>{fmtDate(member.valid_until)}</strong></div>
          <label className="block"><span className="label">Number of years</span>
            <Select value={years} onChange={(e) => setYears(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y} year{y > 1 ? 's' : ''}</option>)}</Select></label>
          <div className="rounded-lg bg-navy-50 p-4 text-sm">
            <div className="flex justify-between"><span>Years covered</span><strong>{cov.start}{cov.end !== cov.start && ` – ${cov.end}`}</strong></div>
            <div className="flex justify-between"><span>New validity after payment</span><strong>{fmtDate(cov.validUntil)}</strong></div>
            <div className="mt-2 flex justify-between border-t border-navy-200 pt-2 text-base"><span>Estimated amount</span><strong>{bdt((fee.data ?? 0) * years)}</strong></div>
            <p className="mt-1 text-xs text-navy-400">Final amount is calculated by the system using the fee schedule and any active offers.</p>
          </div>
          <Button variant="gold" onClick={() => req.mutate()} loading={req.isPending} disabled={!!open.data?.length || member.status === 'pending_approval'}>Generate invoice</Button>
        </div>
      </Card>
    </>
  );
}
