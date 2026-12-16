import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fmtDate } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Button, Spinner } from '../../components/ui';
import { Html, PageHero } from './Shared';
import NotFound from './NotFound';

export default function NewsDetail() {
  const { slug } = useParams(); const { pick } = useI18n();
  const q = useQuery({ queryKey: ['post', slug], queryFn: async () => (await supabase.from('cms_posts').select('*').eq('slug', slug!).maybeSingle()).data });
  if (q.isLoading) return <Spinner />;
  if (!q.data) return <NotFound />;
  const p = q.data;
  return (
    <>
      <PageHero title={pick(p, 'title')} eyebrow={`${p.post_type.replace('_', ' ')} · ${fmtDate(p.publish_at ?? p.created_at)}`} />
      <article className="container-page max-w-3xl py-12">
        {p.cover_image && <img src={p.cover_image} alt="" className="mb-8 w-full rounded-lg" />}
        <Html html={pick(p, 'body') || `<p>${pick(p, 'excerpt')}</p>`} />
        {p.attachment_url && <Button variant="outline" icon={<Download className="h-4 w-4" />} onClick={() => window.open(p.attachment_url, '_blank', 'noopener')}>Download attachment</Button>}
        <div className="mt-10"><Button variant="ghost" to="/news">← All news</Button></div>
      </article>
    </>
  );
}
