import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../i18n/I18n';
import { Empty, Spinner } from '../../components/ui';
import { PageHero, Section } from './Shared';

export default function Committees() {
  const { pick } = useI18n();
  const q = useQuery({ queryKey: ['committees-public'], queryFn: async () =>
    (await supabase.from('committees').select('*, committee_members(*)').eq('is_active', true).order('sort_order')).data ?? [] });
  return (
    <>
      <PageHero title="Standing Committees" eyebrow="Governance" />
      <Section>
        {q.isLoading ? <Spinner /> : !q.data?.length ? <Empty title="Committee information will be published soon." /> : (
          <div className="grid gap-6 md:grid-cols-2">
            {q.data.map((c) => (
              <div key={c.id} className="card p-6">
                <h3 className="text-2xl font-semibold">{pick(c, 'name')}</h3>{c.term_label && <div className="text-xs text-gold-600">{c.term_label}</div>}
                {c.description && <p className="mt-2 text-sm text-navy-500">{c.description}</p>}
                <ul className="mt-4 divide-y divide-navy-50">
                  {[...(c.committee_members ?? [])].sort((a: { sort_order: number }, b: { sort_order: number }) => a.sort_order - b.sort_order).map((m: Record<string, string>) => (
                    <li key={m.id} className="flex justify-between py-2 text-sm"><span>{m.person_name}{m.company && <span className="text-navy-400"> · {m.company}</span>}</span><span className="text-gold-600">{m.role}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}
