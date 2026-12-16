import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fmtDate } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Empty, Spinner, Tabs } from '../../components/ui';
import { PageHero } from './Shared';

const cats = [['all', 'All'], ['annual_report', 'Annual Reports'], ['newsletter', 'Newsletters'], ['research', 'Research'], ['press_release', 'Press Releases'], ['directory', 'Directories'], ['other', 'Other']];
export default function Publications() {
  const { pick } = useI18n(); const [cat, setCat] = useState('all');
  const q = useQuery({ queryKey: ['pubs', cat], queryFn: async () => {
    let qy = supabase.from('publications').select('*').in('status', ['published', 'scheduled']);
    if (cat !== 'all') qy = qy.eq('category', cat);
    return (await qy.order('published_on', { ascending: false, nullsFirst: false })).data ?? [];
  } });
  return (
    <>
      <PageHero title="Publications" eyebrow="Resources" />
      <div className="container-page py-10">
        <Tabs value={cat} onChange={setCat} tabs={cats.map(([value, label]) => ({ value, label }))} />
        {q.isLoading ? <Spinner /> : !q.data?.length ? <Empty /> : (
          <div className="grid gap-4 md:grid-cols-2">
            {q.data.map((p) => (
              <a key={p.id} href={p.file_url} target="_blank" rel="noopener noreferrer" className="card flex items-center gap-4 p-5 hover:border-gold-300">
                <div className="grid h-16 w-12 shrink-0 place-items-center overflow-hidden rounded bg-navy-800">{p.cover_image ? <img src={p.cover_image} alt="" className="h-full w-full object-cover" /> : <FileText className="h-6 w-6 text-gold-400" />}</div>
                <div className="min-w-0 flex-1"><h2 className="font-sans font-semibold">{pick(p, 'title')}</h2><div className="text-xs capitalize text-navy-400">{p.category.replace('_', ' ')} · {fmtDate(p.published_on)}</div>{p.description && <p className="mt-1 line-clamp-2 text-sm text-navy-500">{p.description}</p>}</div>
                <Download className="h-5 w-5 text-gold-500" />
              </a>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
