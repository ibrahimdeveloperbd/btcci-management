import type { ReactNode } from 'react';
export function PageHero({ title, subtitle, eyebrow }: { title: string; subtitle?: string; eyebrow?: string }) {
  return (
    <section className="relative overflow-hidden bg-navy-800 text-white">
      <div className="absolute inset-0 opacity-10" style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, #9B742C 0, transparent 40%), radial-gradient(circle at 80% 60%, #9B742C 0, transparent 35%)' }} />
      <div className="container-page relative py-14">
        {eyebrow && <div className="mb-2 text-xs font-semibold uppercase tracking-[.25em] text-gold-400">{eyebrow}</div>}
        <h1 className="text-4xl font-semibold md:text-5xl">{title}</h1>
        {subtitle && <p className="mt-3 max-w-2xl text-navy-200">{subtitle}</p>}
      </div>
    </section>
  );
}
export function Section({ title, eyebrow, children, action, className = '' }: { title?: string; eyebrow?: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section className={`py-16 ${className}`}>
      <div className="container-page">
        {title && (
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>{eyebrow && <div className="mb-1 text-xs font-semibold uppercase tracking-[.25em] text-gold-600">{eyebrow}</div>}
              <h2 className="text-3xl font-semibold md:text-4xl">{title}</h2><div className="gold-rule mt-3" /></div>
            {action}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}
/** Renders CMS HTML authored by authorised staff (RLS restricts writers to cms.manage). Scripts/handlers are stripped. */
export function Html({ html }: { html?: string | null }) {
  const safe = (html ?? '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '').replace(/\son\w+='[^']*'/gi, '').replace(/javascript:/gi, '');
  return <div className="prose-btcci text-navy-700" dangerouslySetInnerHTML={{ __html: safe }} />;
}
