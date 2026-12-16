import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../i18n/I18n';
import { Empty, Select, Spinner } from '../../components/ui';
import { PageHero, Section } from './Shared';

export default function Board() {
  const { pick } = useI18n();
  const terms = useQuery({ queryKey: ['board_terms'], queryFn: async () => (await supabase.from('board_terms').select('*').order('start_year', { ascending: false })).data ?? [] });
  const [termId, setTermId] = useState<string>('');
  const active = termId || terms.data?.find((t) => t.is_current)?.id || terms.data?.[0]?.id;
  const members = useQuery({ queryKey: ['board', active], enabled: !!active, queryFn: async () =>
    (await supabase.from('board_members').select('*, board_positions(name_en,name_bn,rank)').eq('term_id', active!).order('sort_order')).data ?? [] });
  const past = useQuery({ queryKey: ['past_presidents'], queryFn: async () => (await supabase.from('past_presidents').select('*').order('from_year', { ascending: false })).data ?? [] });
  const rows = [...(members.data ?? [])].sort((a, b) => (a.board_positions?.rank ?? 99) - (b.board_positions?.rank ?? 99) || a.sort_order - b.sort_order);
  return (
    <>
      <PageHero title="Board of Directors" eyebrow="Leadership" subtitle="The elected Board of Directors guides the Chamber's strategy and represents its members." />
      <Section>
        {!!terms.data?.length && (
          <div className="mb-8 flex items-center gap-3"><span className="label mb-0">Board term</span>
            <Select className="max-w-xs" value={active} onChange={(e) => setTermId(e.target.value)}>{terms.data.map((t) => <option key={t.id} value={t.id}>{t.title}{t.is_current ? ' (current)' : ''}</option>)}</Select></div>
        )}
        {members.isLoading || terms.isLoading ? <Spinner /> : !rows.length ? <Empty title="Board information will be published soon." /> : (
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {rows.map((m) => (
              <div key={m.id} className="card overflow-hidden">
                <div className="aspect-[4/5] bg-navy-100">{m.photo_url && <img src={m.photo_url} alt={m.person_name} loading="lazy" className="h-full w-full object-cover" />}</div>
                <div className="border-t-2 border-gold-500 p-4"><h3 className="font-sans font-semibold">{m.person_name}</h3>
                  <div className="text-sm text-gold-600">{pick(m.board_positions, 'name')}</div>{m.company && <div className="text-xs text-navy-400">{m.company}</div>}</div>
              </div>
            ))}
          </div>
        )}
      </Section>
      {!!past.data?.length && (
        <Section title="Past Presidents" className="bg-white">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {past.data.map((p) => (
              <div key={p.id} className="flex items-center gap-4 rounded-lg border border-navy-100 p-4">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full bg-navy-100">{p.photo_url && <img src={p.photo_url} alt="" className="h-full w-full object-cover" />}</div>
                <div><div className="font-semibold">{p.person_name}</div><div className="text-sm text-gold-600">{p.from_year}{p.to_year ? `–${p.to_year}` : '–present'}</div>{p.company && <div className="text-xs text-navy-400">{p.company}</div>}</div>
              </div>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
