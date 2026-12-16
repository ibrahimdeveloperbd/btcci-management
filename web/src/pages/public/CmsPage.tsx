import { useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../i18n/I18n';
import { Button, Spinner } from '../../components/ui';
import { Html, PageHero } from './Shared';
import NotFound from './NotFound';

export default function CmsPage() {
  const { slug: param } = useParams(); const loc = useLocation(); const { pick } = useI18n();
  const slug = param ?? loc.pathname.replace(/^\//, '');
  const q = useQuery({ queryKey: ['page', slug], queryFn: async () => (await supabase.from('cms_pages').select('*').eq('slug', slug).maybeSingle()).data });
  if (q.isLoading) return <Spinner />;
  if (!q.data) return <NotFound />;
  return (
    <>
      <PageHero title={pick(q.data, 'title')} eyebrow="BTCCI" />
      <div className="container-page grid gap-10 py-14 lg:grid-cols-3">
        <article className="lg:col-span-2"><Html html={pick(q.data, 'body')} /></article>
        {slug === 'membership' && (
          <aside className="card h-fit p-6">
            <h3 className="font-sans font-semibold">Ready to join?</h3>
            <p className="mt-2 text-sm text-navy-500">Apply online for General or Associate membership and track your application at any time.</p>
            <div className="mt-4 flex flex-col gap-2"><Button variant="gold" to="/apply">Apply for Membership</Button><Button variant="outline" to="/track">Track Application</Button></div>
          </aside>
        )}
      </div>
    </>
  );
}
