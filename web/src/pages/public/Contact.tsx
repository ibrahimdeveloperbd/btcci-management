import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, MapPin, Phone } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../i18n/I18n';
import { Button, Field, Input, Textarea, useToast } from '../../components/ui';
import { useOrg } from '../../layouts/PublicLayout';
import { PageHero } from './Shared';

const schema = z.object({ name: z.string().trim().min(2, 'Required'), email: z.string().trim().email('Enter a valid e-mail'), phone: z.string().optional(), subject: z.string().optional(), message: z.string().trim().min(10, 'Please write at least 10 characters').max(5000) });
type F = z.infer<typeof schema>;

export default function Contact() {
  const { t } = useI18n(); const org = useOrg().data; const toast = useToast(); const [sent, setSent] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting }, reset } = useForm<F>({ resolver: zodResolver(schema) });
  const onSubmit = async (v: F) => {
    const { error } = await supabase.from('contact_messages').insert(v);
    if (error) return toast.error(error.message);
    setSent(true); reset();
  };
  return (
    <>
      <PageHero title={t('contact.title')} eyebrow="Get in touch" />
      <div className="container-page grid gap-10 py-12 lg:grid-cols-3">
        <div className="space-y-4">
          {org?.address && <div className="flex gap-3"><MapPin className="h-5 w-5 shrink-0 text-gold-500" /><span>{org.address}</span></div>}
          {org?.phone && <div className="flex gap-3"><Phone className="h-5 w-5 text-gold-500" />{org.phone}</div>}
          {org?.email && <div className="flex gap-3"><Mail className="h-5 w-5 text-gold-500" /><a href={`mailto:${org.email}`} className="hover:underline">{org.email}</a></div>}
        </div>
        <form onSubmit={handleSubmit(onSubmit)} className="card grid gap-4 p-6 sm:grid-cols-2 lg:col-span-2">
          {sent && <div className="rounded bg-emerald-50 p-3 text-sm text-emerald-800 sm:col-span-2">Thank you — your message has been sent to the BTCCI secretariat.</div>}
          <Field label="Name" required error={errors.name?.message}><Input {...register('name')} /></Field>
          <Field label="E-mail" required error={errors.email?.message}><Input type="email" {...register('email')} /></Field>
          <Field label="Phone"><Input {...register('phone')} /></Field>
          <Field label="Subject"><Input {...register('subject')} /></Field>
          <Field label="Message" required error={errors.message?.message} className="sm:col-span-2"><Textarea rows={6} {...register('message')} /></Field>
          <div className="sm:col-span-2"><Button type="submit" loading={isSubmitting}>{t('common.submit')}</Button></div>
        </form>
      </div>
    </>
  );
}
