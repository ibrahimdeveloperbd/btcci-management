import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Globe } from 'lucide-react';
import { publicUrl, rpc, supabase } from '../../lib/supabase';
import { useI18n } from '../../i18n/I18n';
import { Empty, ErrorBox, Input, Pager, Select, Spinner } from '../../components/ui';
import { PageHero } from './Shared';

type Row = { id: string; membership_number: string | null; company_name: string; representative: string | null; designation: string | null; category_code: string | null; sector: string | null; website: string | null; company_email: string | null; company_phone: string | null; logo_path: string | null; total_count: number };
const SIZE = 24;

export default function Directory() {
  const { t } = useI18n();
  const [q, setQ] = useState(''); const [cat, setCat] = useState(''); const [sector, setSector] = useState(''); const [page, setPage] = useState(0);
  const sectors = useQuery({ queryKey: ['sectors'], queryFn: async () => (await supabase.from('business_sectors').select('id,name_en').eq('is_active', true).order('name_en')).data ?? [] });
  const list = useQuery({
    queryKey: ['directory', q, cat, sector, page],
    queryFn: () => rpc<Row[]>('public_member_directory', { p_search: q || null, p_category: cat || null, p_sector: sector || null, p_limit: SIZE, p_offset: page * SIZE }),
  });
  const rows = list.data ?? [];
  return (
    <>
      <PageHero title={t('directory.title')} eyebrow="Our Members" subtitle="Businesses building trade between Bangladesh and Thailand." />
      <div className="container-page py-10">
        <div className="card mb-6 grid gap-3 p-4 md:grid-cols-4">
          <Input className="md:col-span-2" placeholder={t('directory.search')} value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} aria-label={t('common.search')} />
          <Select value={cat} onChange={(e) => { setCat(e.target.value); setPage(0); }} aria-label="Category">
            <option value="">All categories</option><option value="general">General</option><option value="associate">Associate</option><option value="honorary">Honorary</option>
          </Select>
          <Select value={sector} onChange={(e) => { setSector(e.target.value); setPage(0); }} aria-label="Sector">
            <option value="">All sectors</option>{sectors.data?.map((s) => <option key={s.id} value={s.id}>{s.name_en}</option>)}
          </Select>
        </div>
        {list.error ? <ErrorBox error={list.error} /> : list.isLoading ? <Spinner /> : !rows.length ? <Empty title="No members match your search." /> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((m) => (
                <div key={m.id} className="card flex gap-4 p-5">
                  <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-navy-100 bg-navy-50">
                    {m.logo_path ? <img src={publicUrl('member-public', m.logo_path)} alt="" loading="lazy" className="h-full w-full object-contain" /> : <Building2 className="h-6 w-6 text-navy-300" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-sans font-semibold leading-snug">{m.company_name}</h3>
                    {m.representative && <div className="text-sm text-navy-500">{m.representative}{m.designation && `, ${m.designation}`}</div>}
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      {m.membership_number && <span className="rounded bg-navy-800 px-2 py-0.5 text-gold-300">{m.membership_number}</span>}
                      {m.category_code && <span className="rounded bg-gold-50 px-2 py-0.5 capitalize text-gold-700">{m.category_code}</span>}
                      {m.sector && <span className="rounded bg-navy-50 px-2 py-0.5 text-navy-600">{m.sector}</span>}
                    </div>
                    {m.website && <a href={/^https?:/.test(m.website) ? m.website : `https://${m.website}`} target="_blank" rel="noopener noreferrer" className="mt-2 flex items-center gap-1 truncate text-xs text-gold-600 hover:underline"><Globe className="h-3 w-3" />{m.website}</a>}
                  </div>
                </div>
              ))}
            </div>
            <Pager page={page} pageSize={SIZE} total={Number(rows[0]?.total_count ?? 0)} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}
