import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PlayCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fmtDate } from '../../lib/format';
import { useI18n } from '../../i18n/I18n';
import { Button, Empty, Modal, Spinner } from '../../components/ui';
import { PageHero } from './Shared';

function youtubeId(url: string) { return url.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/)?.[1]; }

export default function Gallery() {
  const { pick } = useI18n(); const [params, setParams] = useSearchParams(); const album = params.get('album');
  const [view, setView] = useState<Record<string, string> | null>(null);
  const albums = useQuery({ queryKey: ['albums'], queryFn: async () => (await supabase.from('gallery_albums').select('*').in('status', ['published', 'scheduled']).order('event_date', { ascending: false, nullsFirst: false })).data ?? [] });
  const items = useQuery({ queryKey: ['album', album], enabled: !!album, queryFn: async () => (await supabase.from('gallery_items').select('*').eq('album_id', album!).order('sort_order')).data ?? [] });
  const current = albums.data?.find((a) => a.id === album);
  return (
    <>
      <PageHero title={current ? pick(current, 'title') : 'Photo & Video Gallery'} eyebrow="Gallery" />
      <div className="container-page py-10">
        {album ? (
          <>
            <Button variant="ghost" onClick={() => setParams({})}>← All albums</Button>
            {items.isLoading ? <Spinner /> : !items.data?.length ? <Empty /> : (
              <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                {items.data.map((it) => (
                  <button key={it.id} onClick={() => setView(it)} className="group relative aspect-square overflow-hidden rounded-lg bg-navy-100">
                    {it.media_type === 'photo' ? <img src={it.url} alt={it.caption_en ?? ''} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />
                      : <div className="grid h-full place-items-center bg-navy-800"><PlayCircle className="h-12 w-12 text-gold-400" /></div>}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : albums.isLoading ? <Spinner /> : !albums.data?.length ? <Empty /> : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {albums.data.map((a) => (
              <button key={a.id} onClick={() => setParams({ album: a.id })} className="card group overflow-hidden text-left">
                <div className="aspect-video bg-navy-100">{a.cover_image && <img src={a.cover_image} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />}</div>
                <div className="p-4"><h2 className="font-sans font-semibold">{pick(a, 'title')}</h2><div className="text-xs text-navy-400">{fmtDate(a.event_date)}</div></div>
              </button>
            ))}
          </div>
        )}
      </div>
      <Modal open={!!view} onClose={() => setView(null)} title={view ? pick(view, 'caption') || 'Media' : ''} wide>
        {view?.media_type === 'photo' ? <img src={view.url} alt="" className="w-full rounded" />
          : view && (youtubeId(view.url) ? <iframe className="aspect-video w-full" src={`https://www.youtube-nocookie.com/embed/${youtubeId(view.url)}`} title="Video" allowFullScreen />
          : <video src={view.url} controls className="w-full" />)}
      </Modal>
    </>
  );
}
