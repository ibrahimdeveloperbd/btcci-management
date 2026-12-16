import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fmtDate } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Empty, Pager, Spinner, Tabs } from '../../components/ui';
import { PageHero } from './Shared';

const SIZE = 12;
export default function News() {
  const { pick } = useI18n(); const [type, setType] = useState('all'); const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ['news', type, page],
    queryFn: async () => {
      let qy = supabase.from('cms_posts').select('*', { count: 'exact' }).in('status', ['published', 'scheduled']);
      if (type !== 'all') qy = qy.eq('post_type', type);
      const { data, count } = await qy.order('publish_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).range(page * SIZE, page * SIZE + SIZE - 1);
      return { rows: data ?? [], count: count ?? 0 };
    },
  });
  return (
    <>
      <PageHero title="News & Notices" eyebrow="Updates" />
      <div className="container-page py-10">
        <Tabs value={type} onChange={(v) => { setType(v); setPage(0); }} tabs={[{ value: 'all', label: 'All' }, { value: 'news', label: 'News' }, { value: 'notice', label: 'Notices' }, { value: 'press_release', label: 'Press Releases' }]} />
        {q.isLoading ? <Spinner /> : !q.data?.rows.length ? <Empty /> : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {q.data.rows.map((n) => (
              <Link key={n.id} to={`/news/${n.slug}`} className="card group overflow-hidden">
                <div className="grid aspect-video place-items-center bg-navy-100">{n.cover_image ? <img src={n.cover_image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <FileText className="h-10 w-10 text-navy-300" />}</div>
                <div className="p-5"><div className="text-[10px] uppercase tracking-widest text-gold-600">{n.post_type.replace('_', ' ')} · {fmtDate(n.publish_at ?? n.created_at)}</div>
                  <h2 className="mt-1 font-sans text-base font-semibold group-hover:text-gold-700">{pick(n, 'title')}</h2>
                  <p className="mt-2 line-clamp-3 text-sm text-navy-500">{pick(n, 'excerpt')}</p></div>
              </Link>
            ))}
          </div>
        )}
        {(q.data?.count ?? 0) > SIZE && <Pager page={page} pageSize={SIZE} total={q.data!.count} onPage={setPage} />}
      </div>
    </>
  );
}
