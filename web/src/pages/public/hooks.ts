import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '../../lib/supabase';

/** Public content query — RLS returns only live (published / due scheduled) rows to visitors. */
export function useLive<T = Record<string, any>>(table: string, opts: { eq?: Record<string, unknown>; order?: string; asc?: boolean; limit?: number; select?: string } = {}) {
  return useQuery({
    queryKey: ['live', table, opts],
    queryFn: async () => {
      let q = supabase.from(table).select(opts.select ?? '*');
      Object.entries(opts.eq ?? {}).forEach(([k, v]) => { q = q.eq(k, v as string); });
      if (['cms_pages', 'cms_sliders', 'cms_posts', 'events', 'gallery_albums', 'publications'].includes(table)) q = q.in('status', ['published', 'scheduled']);
      if (opts.order) q = q.order(opts.order, { ascending: opts.asc ?? false });
      if (opts.limit) q = q.limit(opts.limit);
      return unwrap(await q) as unknown as T[];
    },
  });
}
