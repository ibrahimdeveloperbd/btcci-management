import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Trash2, Upload } from 'lucide-react';
import { signedUrl, supabase, unwrap, uploadFile } from '../../lib/supabase';
import { fmtDateTime, titleCase } from '../../lib/format';
import { useAuth } from '../../auth/AuthProvider';
import { Badge, Button, Card, DataTable, Field, Input, PageHeader, Select, usePrompt, useToast } from '../../components/ui';

const TYPES = ['nid', 'trade_license', 'tin', 'photo', 'company_profile', 'incorporation', 'other'];
export default function Documents() {
  const { member } = useAuth(); const toast = useToast(); const qc = useQueryClient(); const ask = usePrompt();
  const [type, setType] = useState('trade_license'); const [file, setFile] = useState<File | null>(null);
  const q = useQuery({ queryKey: ['my-docs'], queryFn: async () => (await supabase.from('member_documents').select('*').order('uploaded_at', { ascending: false })).data ?? [] });
  const up = useMutation({
    mutationFn: async () => {
      const path = await uploadFile('member-documents', member!.id, file!);
      unwrap(await supabase.from('member_documents').insert({ member_id: member!.id, doc_type: type, storage_path: path, file_name: file!.name, status: 'pending' }).select());
    },
    onSuccess: () => { toast.success('Uploaded — awaiting verification'); setFile(null); qc.invalidateQueries({ queryKey: ['my-docs'] }); }, onError: toast.error,
  });
  const del = useMutation({
    mutationFn: async (id: string) => { const d = unwrap(await supabase.from('member_documents').delete().eq('id', id).select()); if (!(d as unknown[]).length) throw new Error('Only pending documents can be removed'); },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-docs'] }), onError: toast.error,
  });
  return (
    <>
      <PageHeader title="Documents" subtitle="Private documents are visible only to you and authorised BTCCI staff." />
      <Card title="Upload a document" className="mb-6">
        <form onSubmit={(e) => { e.preventDefault(); if (file) up.mutate(); }} className="grid items-end gap-4 sm:grid-cols-3">
          <Field label="Type"><Select value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
          <Field label="File" hint="PDF/JPG/PNG, max 5 MB"><Input type="file" accept=".pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <Button type="submit" icon={<Upload className="h-4 w-4" />} disabled={!file} loading={up.isPending}>Upload</Button>
        </form>
      </Card>
      <Card>
        <DataTable loading={q.isLoading} rows={q.data} empty="No documents uploaded." columns={[
          { key: 'doc_type', label: 'Type', render: (r) => titleCase(r.doc_type) }, { key: 'file_name', label: 'File' },
          { key: 'uploaded_at', label: 'Uploaded', render: (r) => fmtDateTime(r.uploaded_at) },
          { key: 'status', label: 'Verification', render: (r) => <div><Badge status={r.status} />{r.review_remarks && <div className="mt-1 text-xs text-navy-400">{r.review_remarks}</div>}</div> },
          { key: 'a', label: '', render: (r) => <div className="flex gap-1">
            <Button size="sm" variant="ghost" aria-label="View" onClick={async () => { try { window.open(await signedUrl('member-documents', r.storage_path), '_blank', 'noopener'); } catch (e) { toast.error(e); } }}><Eye className="h-4 w-4" /></Button>
            {r.status === 'pending' && <Button size="sm" variant="ghost" aria-label="Remove" onClick={async () => { if (await ask({ title: 'Remove document?', danger: true, confirmLabel: 'Remove' }) !== null) del.mutate(r.id); }}><Trash2 className="h-4 w-4 text-red-600" /></Button>}
          </div> },
        ]} />
      </Card>
    </>
  );
}
