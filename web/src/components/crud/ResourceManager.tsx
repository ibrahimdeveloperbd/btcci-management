// Config-driven CRUD screen used for CMS, governance and configuration tables.
// All reads/writes go straight to Supabase; RLS decides what is permitted.
import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { orIlike, publicUrl, supabase, unwrap, uploadFile } from '../../lib/supabase';
import { fmtDateTime, slugify } from '../../lib/format';
import { Badge, Button, Card, DataTable, Field, Input, Modal, Pager, Select, Textarea, usePrompt, useToast, type Col } from '../ui';

export type FieldDef = {
  name: string; label: string;
  type?: 'text' | 'textarea' | 'html' | 'number' | 'date' | 'datetime' | 'select' | 'boolean' | 'image' | 'file' | 'json' | 'relation' | 'slug';
  options?: { value: string; label: string }[];
  relation?: { table: string; label: string; filter?: Record<string, unknown>; order?: string };
  required?: boolean; hint?: string; from?: string; full?: boolean; default?: unknown;
};
export type ResourceConfig = {
  table: string; title: string; subtitle?: string;
  fields: FieldDef[]; columns: Col<Row>[];
  searchFields?: string[]; order?: { column: string; ascending?: boolean };
  filters?: { name: string; label: string; options: { value: string; label: string }[] }[];
  fixed?: Record<string, unknown>; // e.g. { post_type: 'news' }
  canDelete?: boolean; sortable?: boolean; pageSize?: number; select?: string;
  rowActions?: (row: Row, refresh: () => void) => ReactNode;
};
type Row = Record<string, any> & { id: string };

export const statusField: FieldDef = { name: 'status', label: 'Status', type: 'select', default: 'draft',
  options: ['draft', 'published', 'scheduled', 'archived'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) };
export const publishAtField: FieldDef = { name: 'publish_at', label: 'Publish at (for scheduled)', type: 'datetime', hint: 'Leave empty to publish immediately when status is Published.' };

export function ResourceManager({ config }: { config: ResourceConfig }) {
  const qc = useQueryClient(); const toast = useToast(); const ask = usePrompt();
  const [page, setPage] = useState(0); const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Row | null>(null);
  const size = config.pageSize ?? 20;
  const key = [config.table, config.fixed, page, q, filters];

  const list = useQuery({
    queryKey: key,
    queryFn: async () => {
      let qy = supabase.from(config.table).select(config.select ?? '*', { count: 'exact' });
      Object.entries(config.fixed ?? {}).forEach(([k, v]) => { qy = qy.eq(k, v as string); });
      Object.entries(filters).forEach(([k, v]) => { if (v) qy = qy.eq(k, v); });
      if (q.trim() && config.searchFields?.length) qy = qy.or(orIlike(config.searchFields, q));
      const o = config.order ?? (config.sortable ? { column: 'sort_order', ascending: true } : { column: 'created_at', ascending: false });
      qy = qy.order(o.column, { ascending: o.ascending ?? false }).range(page * size, page * size + size - 1);
      const { data, error, count } = await qy;
      if (error) throw new Error(error.message);
      return { rows: (data ?? []) as unknown as Row[], count: count ?? 0 };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: [config.table] });

  const del = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from(config.table).delete().eq('id', id).select()),
    onSuccess: (d) => { if (!(d as unknown[]).length) toast.error('Not deleted — you may not have permission.'); else toast.success('Deleted'); refresh(); },
    onError: toast.error,
  });
  const move = useMutation({
    mutationFn: async ({ row, dir }: { row: Row; dir: -1 | 1 }) => {
      const rows = list.data?.rows ?? []; const i = rows.findIndex((r) => r.id === row.id); const other = rows[i + dir];
      if (!other) return;
      const a = row.sort_order ?? i, b = other.sort_order ?? i + dir;
      await supabase.from(config.table).update({ sort_order: b === a ? a + dir : b }).eq('id', row.id);
      await supabase.from(config.table).update({ sort_order: a }).eq('id', other.id);
    },
    onSuccess: refresh, onError: toast.error,
  });

  const columns: Col<Row>[] = [
    ...config.columns,
    { key: '_a', label: '', className: 'text-right', render: (r) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {config.rowActions?.(r, refresh)}
        {config.sortable && <>
          <Button size="sm" variant="ghost" aria-label="Move up" onClick={() => move.mutate({ row: r, dir: -1 })}><ArrowUp className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant="ghost" aria-label="Move down" onClick={() => move.mutate({ row: r, dir: 1 })}><ArrowDown className="h-3.5 w-3.5" /></Button>
        </>}
        <Button size="sm" variant="ghost" aria-label="Edit" onClick={() => setEditing(r)}><Pencil className="h-3.5 w-3.5" /></Button>
        {config.canDelete !== false && (
          <Button size="sm" variant="ghost" aria-label="Delete" onClick={async () => {
            if (await ask({ title: 'Delete this record?', message: 'This cannot be undone. Consider archiving instead.', confirmLabel: 'Delete', danger: true }) !== null) del.mutate(r.id);
          }}><Trash2 className="h-3.5 w-3.5 text-red-600" /></Button>
        )}
      </div>) },
  ];

  return (
    <Card title={config.title} actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({} as Row)}>Add new</Button>}>
      {config.subtitle && <p className="-mt-1 mb-4 text-sm text-navy-400">{config.subtitle}</p>}
      {(config.searchFields || config.filters) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {config.searchFields && <Input className="max-w-xs" placeholder="Search…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />}
          {config.filters?.map((f) => (
            <Select key={f.name} className="max-w-[12rem]" value={filters[f.name] ?? ''} onChange={(e) => { setFilters({ ...filters, [f.name]: e.target.value }); setPage(0); }}>
              <option value="">{f.label}: All</option>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          ))}
        </div>
      )}
      <DataTable columns={columns} rows={list.data?.rows} loading={list.isLoading} error={list.error} onRowClick={setEditing} />
      {(list.data?.count ?? 0) > size && <Pager page={page} pageSize={size} total={list.data!.count} onPage={setPage} />}
      {editing && <ResourceForm config={config} row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />}
    </Card>
  );
}

function toLocalInput(v?: string | null) { if (!v) return ''; const d = new Date(v); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }

function ResourceForm({ config, row, onClose, onSaved }: { config: ResourceConfig; row: Row; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const isNew = !row.id;
  const [values, setValues] = useState<Record<string, any>>(() => {
    const v: Record<string, any> = {};
    config.fields.forEach((f) => {
      const cur = row[f.name] ?? f.default ?? (f.type === 'boolean' ? false : '');
      v[f.name] = f.type === 'datetime' ? toLocalInput(cur) : f.type === 'json' ? JSON.stringify(cur ?? [], null, 2) : cur;
    });
    return v;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, val: unknown) => setValues((s) => {
    const next = { ...s, [k]: val };
    config.fields.filter((f) => f.type === 'slug' && f.from === k && isNew).forEach((f) => { next[f.name] = slugify(String(val)); });
    return next;
  });

  const save = useMutation({
    mutationFn: async () => {
      const errs: Record<string, string> = {};
      const payload: Record<string, unknown> = { ...(config.fixed ?? {}) };
      for (const f of config.fields) {
        let v = values[f.name];
        if (f.required && (v === '' || v == null)) errs[f.name] = 'Required';
        if (f.type === 'number') v = v === '' ? null : Number(v);
        if (f.type === 'datetime' || f.type === 'date') v = v ? (f.type === 'datetime' ? new Date(v).toISOString() : v) : null;
        if (f.type === 'json') { try { v = JSON.parse(v || '[]'); } catch { errs[f.name] = 'Invalid JSON'; } }
        if (f.type === 'relation' || f.type === 'select') v = v === '' ? null : v;
        if (f.type === 'slug' && v && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v)) errs[f.name] = 'Use lowercase letters, numbers and hyphens';
        payload[f.name] = v === '' ? null : v;
      }
      if (payload.status === 'scheduled' && !payload.publish_at) errs.publish_at = 'Scheduled content needs a publish time';
      setErrors(errs);
      if (Object.keys(errs).length) throw new Error('Please fix the highlighted fields.');
      const res = isNew ? await supabase.from(config.table).insert(payload).select() : await supabase.from(config.table).update(payload).eq('id', row.id).select();
      const d = unwrap(res) as unknown[];
      if (!d.length) throw new Error('Not saved — you may not have permission.');
    },
    onSuccess: () => { toast.success('Saved'); onSaved(); }, onError: toast.error,
  });

  return (
    <Modal open onClose={onClose} title={`${isNew ? 'Add' : 'Edit'} — ${config.title}`} wide>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {config.fields.map((f) => (
          <Field key={f.name} label={f.label} required={f.required} error={errors[f.name]} hint={f.hint}
                 className={f.full || ['textarea', 'html', 'json'].includes(f.type ?? '') ? 'md:col-span-2' : ''}>
            <FieldInput f={f} value={values[f.name]} onChange={(v) => set(f.name, v)} />
          </Field>
        ))}
        {!isNew && row.updated_at && <p className="text-xs text-navy-400 md:col-span-2">Last updated {fmtDateTime(row.updated_at)}</p>}
        <div className="flex justify-end gap-2 md:col-span-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function FieldInput({ f, value, onChange }: { f: FieldDef; value: any; onChange: (v: unknown) => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  const rel = useQuery({
    queryKey: ['rel', f.relation?.table, f.relation?.filter], enabled: f.type === 'relation',
    queryFn: async () => {
      let q = supabase.from(f.relation!.table).select(`id, ${f.relation!.label}`).limit(1000);
      Object.entries(f.relation!.filter ?? {}).forEach(([k, v]) => { q = q.eq(k, v as string); });
      if (f.relation!.order) q = q.order(f.relation!.order);
      return (unwrap(await q) as unknown as Record<string, string>[]);
    },
  });
  const preview = useMemo(() => (f.type === 'image' && value ? publicUrl('public-media', value) : ''), [f.type, value]);
  switch (f.type) {
    case 'textarea': return <Textarea value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'html': return <Textarea className="min-h-[220px] font-mono text-xs" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="<p>Paragraph…</p>" />;
    case 'json': return <Textarea className="min-h-[160px] font-mono text-xs" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'number': return <Input type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'date': return <Input type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'datetime': return <Input type="datetime-local" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'boolean': return <div className="pt-1"><input type="checkbox" className="h-4 w-4 accent-gold-500" checked={!!value} onChange={(e) => onChange(e.target.checked)} /></div>;
    case 'select': return <Select value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
    case 'relation': return <Select value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{rel.data?.map((o) => <option key={o.id} value={o.id}>{o[f.relation!.label]}</option>)}</Select>;
    case 'image': case 'file': return (
      <div className="flex items-center gap-3">
        {preview && <img src={preview} alt="" className="h-12 w-16 rounded object-cover" />}
        <Input value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="URL or upload" />
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-navy-200 px-3 py-2 text-xs hover:border-gold-400">
          <Upload className="h-3.5 w-3.5" />{busy ? '…' : 'Upload'}
          <input type="file" className="hidden" accept={f.type === 'image' ? 'image/*' : undefined} onChange={async (e) => {
            const file = e.target.files?.[0]; if (!file) return; setBusy(true);
            try { const p = await uploadFile('public-media', 'cms', file); onChange(publicUrl('public-media', p)); } catch (err) { toast.error(err); } finally { setBusy(false); }
          }} />
        </label>
      </div>);
    default: return <Input value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  }
}

export const statusCol: Col<Row> = { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> };
