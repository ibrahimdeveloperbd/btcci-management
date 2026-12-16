import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Copy } from 'lucide-react';
import { rpc, supabase } from '../../lib/supabase';
import { bdt } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Button, ErrorBox, Field, Input, Notice, Select, Textarea } from '../../components/ui';
import { PageHero } from './Shared';

// Only General and Associate are publicly applicable. Honorary is by Board invitation. Corporate is not a category.
const schema = z.object({
  category_code: z.enum(['general', 'associate'], { message: 'Choose a membership category' }),
  applicant_name: z.string().trim().min(2, 'Required'),
  applicant_designation: z.string().trim().min(2, 'Required'),
  applicant_email: z.string().trim().email('Enter a valid e-mail'),
  applicant_phone: z.string().trim().regex(/^(\+?88)?01[3-9]\d{8}$/, 'Enter a valid Bangladeshi mobile number'),
  nid_number: z.string().trim().regex(/^(\d{10}|\d{13}|\d{17})$/, 'NID must be 10, 13 or 17 digits'),
  date_of_birth: z.string().optional(),
  company_name: z.string().trim().min(2, 'Required'),
  company_address: z.string().trim().min(5, 'Required'),
  business_sector_id: z.string().optional(),
  business_type: z.string().optional(),
  trade_license_no: z.string().trim().min(2, 'Required'),
  tin_no: z.string().optional(),
  website: z.string().optional(),
  company_phone: z.string().optional(),
  company_email: z.union([z.literal(''), z.string().email('Invalid e-mail')]).optional(),
  thai_business_link: z.string().optional(),
  remarks: z.string().optional(),
  consent: z.literal(true, { message: 'You must confirm the declaration' }),
});
type F = z.infer<typeof schema>;
const DOCS = [
  { key: 'nid', label: 'Applicant NID (front & back)', required: true },
  { key: 'trade_license', label: 'Trade Licence', required: true },
  { key: 'tin', label: 'TIN Certificate', required: false },
  { key: 'photo', label: 'Applicant photograph', required: true },
  { key: 'company_profile', label: 'Company profile (PDF)', required: false },
];

export default function Apply() {
  const { t } = useI18n();
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [fileErr, setFileErr] = useState(''); const [err, setErr] = useState<unknown>(null);
  const [done, setDone] = useState<{ tracking_id: string; uploaded: number; failed: number } | null>(null);
  const sectors = useQuery({ queryKey: ['sectors'], queryFn: async () => (await supabase.from('business_sectors').select('id,name_en').eq('is_active', true).order('name_en')).data ?? [] });
  const fees = useQuery({ queryKey: ['fees-public'], queryFn: async () => (await supabase.from('fee_schedules').select('fee_type,amount,effective_from,effective_to,category_code').eq('is_active', true)).data ?? [] });
  const today = new Date().toISOString().slice(0, 10);
  const fee = (type: string) => fees.data?.find((f) => f.fee_type === type && !f.category_code && f.effective_from <= today && (!f.effective_to || f.effective_to >= today))?.amount;
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<F>({ resolver: zodResolver(schema) });

  const onSubmit = async (v: F) => {
    setErr(null);
    const missing = DOCS.filter((d) => d.required && !files[d.key]);
    const big = Object.values(files).find((f) => f && f.size > 5 * 1024 * 1024);
    if (missing.length) return setFileErr(`Please attach: ${missing.map((m) => m.label).join(', ')}`);
    if (big) return setFileErr(`${big.name} is larger than 5 MB.`);
    setFileErr('');
    try {
      const { consent: _c, ...payload } = v; void _c;
      const res = await rpc<{ tracking_id: string; upload_token: string }>('submit_membership_application', { p: payload });
      let uploaded = 0, failed = 0; const docs: { doc_type: string; storage_path: string; file_name: string }[] = [];
      for (const d of DOCS) {
        const f = files[d.key]; if (!f) continue;
        const ext = f.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
        const path = `applications/${res.upload_token}/${d.key}-${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from('application-docs').upload(path, f, { contentType: f.type });
        if (error) { failed++; continue; }
        docs.push({ doc_type: d.key, storage_path: path, file_name: f.name }); uploaded++;
      }
      if (docs.length) await rpc('attach_application_documents', { p_tracking: res.tracking_id, p_token: res.upload_token, p_docs: docs });
      setDone({ tracking_id: res.tracking_id, uploaded, failed });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { setErr(e); }
  };

  if (done) return (
    <>
      <PageHero title={t('apply.title')} eyebrow="Membership" />
      <div className="container-page max-w-2xl py-16 text-center">
        <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
        <h2 className="mt-4 text-3xl font-semibold">{t('apply.success')}</h2>
        <p className="mt-2 text-navy-500">Please keep your tracking ID. An acknowledgement has been sent to your e-mail.</p>
        <div className="mx-auto mt-6 flex w-fit items-center gap-3 rounded-lg border-2 border-gold-400 bg-gold-50 px-6 py-4 font-mono text-2xl font-semibold text-navy-800">
          {done.tracking_id}<button aria-label="Copy" onClick={() => navigator.clipboard.writeText(done.tracking_id)}><Copy className="h-5 w-5 text-gold-600" /></button>
        </div>
        {done.failed > 0 && <div className="mt-6"><Notice tone="warn">{done.failed} document(s) could not be uploaded. The secretariat will contact you to collect them.</Notice></div>}
        <Button className="mt-8" to="/track">{t('nav.track')}</Button>
      </div>
    </>
  );

  return (
    <>
      <PageHero title={t('apply.title')} eyebrow="Membership" subtitle="Apply for General or Associate membership of the Bangladesh Thai Chamber of Commerce & Industry." />
      <div className="container-page grid gap-8 py-12 lg:grid-cols-3">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 lg:col-span-2" noValidate>
          <fieldset className="card grid gap-4 p-6 sm:grid-cols-2">
            <legend className="px-2 font-serif text-xl font-semibold">Membership category</legend>
            <Field label="Category" required error={errors.category_code?.message} className="sm:col-span-2">
              <Select {...register('category_code')} defaultValue=""><option value="" disabled>Select…</option><option value="general">General Member</option><option value="associate">Associate Member</option></Select>
            </Field>
          </fieldset>
          <fieldset className="card grid gap-4 p-6 sm:grid-cols-2">
            <legend className="px-2 font-serif text-xl font-semibold">Applicant</legend>
            <Field label="Full name" required error={errors.applicant_name?.message}><Input {...register('applicant_name')} autoComplete="name" /></Field>
            <Field label="Designation" required error={errors.applicant_designation?.message}><Input {...register('applicant_designation')} /></Field>
            <Field label="E-mail" required error={errors.applicant_email?.message}><Input type="email" {...register('applicant_email')} autoComplete="email" /></Field>
            <Field label="Mobile" required error={errors.applicant_phone?.message}><Input {...register('applicant_phone')} placeholder="01XXXXXXXXX" autoComplete="tel" /></Field>
            <Field label="National ID (NID) number" required error={errors.nid_number?.message} hint="Your own NID only."><Input {...register('nid_number')} inputMode="numeric" /></Field>
            <Field label="Date of birth"><Input type="date" {...register('date_of_birth')} /></Field>
          </fieldset>
          <fieldset className="card grid gap-4 p-6 sm:grid-cols-2">
            <legend className="px-2 font-serif text-xl font-semibold">Company</legend>
            <Field label="Company name" required error={errors.company_name?.message} className="sm:col-span-2"><Input {...register('company_name')} /></Field>
            <Field label="Address" required error={errors.company_address?.message} className="sm:col-span-2"><Textarea rows={2} {...register('company_address')} /></Field>
            <Field label="Business sector"><Select {...register('business_sector_id')}><option value="">Select…</option>{sectors.data?.map((s) => <option key={s.id} value={s.id}>{s.name_en}</option>)}</Select></Field>
            <Field label="Nature of business"><Input {...register('business_type')} /></Field>
            <Field label="Trade licence no." required error={errors.trade_license_no?.message}><Input {...register('trade_license_no')} /></Field>
            <Field label="TIN"><Input {...register('tin_no')} /></Field>
            <Field label="Company phone"><Input {...register('company_phone')} /></Field>
            <Field label="Company e-mail" error={errors.company_email?.message}><Input type="email" {...register('company_email')} /></Field>
            <Field label="Website"><Input {...register('website')} placeholder="https://" /></Field>
            <Field label="Business relationship with Thailand" className="sm:col-span-2"><Textarea rows={2} {...register('thai_business_link')} /></Field>
          </fieldset>
          <fieldset className="card grid gap-4 p-6 sm:grid-cols-2">
            <legend className="px-2 font-serif text-xl font-semibold">Documents</legend>
            {DOCS.map((d) => (
              <Field key={d.key} label={d.label} required={d.required} hint="PDF, JPG or PNG, max 5 MB">
                <Input type="file" accept=".pdf,image/jpeg,image/png" onChange={(e) => setFiles({ ...files, [d.key]: e.target.files?.[0] })} />
              </Field>
            ))}
            {fileErr && <div className="sm:col-span-2"><ErrorBox error={fileErr} /></div>}
          </fieldset>
          <div className="card space-y-4 p-6">
            <Field label="Remarks"><Textarea rows={2} {...register('remarks')} /></Field>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-gold-500" {...register('consent')} />
              I declare that the information provided is true and I agree to abide by the Memorandum and Articles of Association of BTCCI.</label>
            {errors.consent && <p className="text-xs text-red-600">{errors.consent.message}</p>}
            {err != null && <ErrorBox error={err} />}
            <Button type="submit" size="lg" variant="gold" loading={isSubmitting}>{t('common.submit')}</Button>
          </div>
        </form>
        <aside className="space-y-4">
          <div className="card p-6">
            <h3 className="font-sans font-semibold">Membership fees</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between"><dt>Registration (one-time)</dt><dd className="font-semibold">{fee('registration') ? bdt(fee('registration')) : '—'}</dd></div>
              <div className="flex justify-between"><dt>Annual fee</dt><dd className="font-semibold">{fee('renewal') ? bdt(fee('renewal')) : '—'}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-navy-400">The membership year runs from 1 January to 31 December. Fees are invoiced after approval.</p>
          </div>
          <Notice>Honorary membership is conferred by the Board of Directors by invitation and cannot be applied for.</Notice>
        </aside>
      </div>
    </>
  );
}
