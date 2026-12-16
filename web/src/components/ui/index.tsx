import { createContext, useCallback, useContext, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Inbox, Loader2, Lock, X } from 'lucide-react';
import { Link } from 'react-router-dom';

// ---------------------------------------------------------------- Button
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'gold' | 'outline' | 'light' | 'ghost' | 'danger'; size?: 'sm' | 'md' | 'lg'; loading?: boolean; to?: string; icon?: ReactNode };
export function Button({ variant = 'primary', size = 'md', loading, className, children, to, icon, disabled, ...rest }: BtnProps) {
  const cls = clsx(
    'inline-flex items-center justify-center gap-2 rounded-md font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
    { sm: 'px-3 py-1.5 text-xs', md: 'px-4 py-2 text-sm', lg: 'px-6 py-3 text-base' }[size],
    {
      primary: 'bg-navy-800 text-white hover:bg-navy-700',
      gold: 'bg-gold-500 text-white hover:bg-gold-600',
      outline: 'border border-navy-200 bg-white text-navy-700 hover:border-gold-400 hover:text-gold-700',
      light: 'border border-white/50 bg-transparent text-white hover:border-gold-300 hover:text-gold-200',
      ghost: 'text-navy-600 hover:bg-navy-50',
      danger: 'bg-red-700 text-white hover:bg-red-800',
    }[variant], className);
  const content = <>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}{children}</>;
  if (to) return <Link to={to} className={cls}>{content}</Link>;
  return <button className={cls} disabled={disabled || loading} {...rest}>{content}</button>;
}

// ---------------------------------------------------------------- Form fields
export function Field({ label, error, hint, children, required, className }: { label?: string; error?: string; hint?: string; children: ReactNode; required?: boolean; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      {label && <span className="label">{label}{required && <span className="text-red-600"> *</span>}</span>}
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-navy-400">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={clsx('input', className)} {...p} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={clsx('input min-h-[90px]', className)} {...p} />;
export const Select = ({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={clsx('input', className)} {...p}>{children}</select>;

// ---------------------------------------------------------------- Layout bits
export function Card({ children, className, title, actions }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={clsx('card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-navy-100 px-5 py-3">
          <h3 className="font-sans text-sm font-semibold uppercase tracking-wide text-navy-600">{title}</h3>
          <div className="flex flex-wrap gap-2">{actions}</div>
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-semibold text-navy-800">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-navy-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
export function StatCard({ label, value, icon, tone = 'navy', to }: { label: string; value: ReactNode; icon?: ReactNode; tone?: 'navy' | 'gold' | 'green' | 'red'; to?: string }) {
  const body = (
    <div className="card flex items-center gap-4 p-5 transition hover:border-gold-300">
      {icon && <div className={clsx('rounded-lg p-3', { navy: 'bg-navy-50 text-navy-700', gold: 'bg-gold-50 text-gold-600', green: 'bg-emerald-50 text-emerald-700', red: 'bg-red-50 text-red-700' }[tone])}>{icon}</div>}
      <div><div className="text-2xl font-semibold text-navy-800">{value}</div><div className="text-xs uppercase tracking-wide text-navy-400">{label}</div></div>
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

// ---------------------------------------------------------------- Status
const tones: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-700 ring-emerald-200', approved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  paid: 'bg-emerald-50 text-emerald-700 ring-emerald-200', verified: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  published: 'bg-emerald-50 text-emerald-700 ring-emerald-200', confirmed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  delivered: 'bg-emerald-50 text-emerald-700 ring-emerald-200', committed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  applied: 'bg-emerald-50 text-emerald-700 ring-emerald-200', completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200', registered: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  pending_approval: 'bg-amber-50 text-amber-800 ring-amber-200', pending: 'bg-amber-50 text-amber-800 ring-amber-200',
  submitted: 'bg-sky-50 text-sky-800 ring-sky-200', under_review: 'bg-sky-50 text-sky-800 ring-sky-200', reviewed: 'bg-sky-50 text-sky-800 ring-sky-200',
  issued: 'bg-sky-50 text-sky-800 ring-sky-200', queued: 'bg-sky-50 text-sky-800 ring-sky-200', accepted: 'bg-sky-50 text-sky-800 ring-sky-200',
  scheduled: 'bg-sky-50 text-sky-800 ring-sky-200', validated: 'bg-sky-50 text-sky-800 ring-sky-200', sending: 'bg-sky-50 text-sky-800 ring-sky-200',
  partially_paid: 'bg-amber-50 text-amber-800 ring-amber-200', clarification_requested: 'bg-amber-50 text-amber-800 ring-amber-200',
  returned: 'bg-amber-50 text-amber-800 ring-amber-200', draft: 'bg-navy-50 text-navy-600 ring-navy-200', staged: 'bg-navy-50 text-navy-600 ring-navy-200',
  not_submitted: 'bg-navy-50 text-navy-600 ring-navy-200', inactive: 'bg-navy-50 text-navy-600 ring-navy-200', archived: 'bg-navy-50 text-navy-500 ring-navy-200',
  rejected: 'bg-red-50 text-red-700 ring-red-200', failed: 'bg-red-50 text-red-700 ring-red-200', suspended: 'bg-red-50 text-red-700 ring-red-200',
  cancelled: 'bg-red-50 text-red-700 ring-red-200', reversed: 'bg-red-50 text-red-700 ring-red-200', left: 'bg-red-50 text-red-700 ring-red-200',
  error: 'bg-red-50 text-red-700 ring-red-200', duplicate: 'bg-amber-50 text-amber-800 ring-amber-200', valid: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  imported: 'bg-emerald-50 text-emerald-700 ring-emerald-200', rolled_back: 'bg-red-50 text-red-700 ring-red-200',
};
const statusLabels: Record<string, string> = { accepted: 'Accepted by provider', pending_approval: 'Pending Approval' };
export function Badge({ status, children }: { status?: string | null; children?: ReactNode }) {
  const s = status ?? '';
  return (
    <span className={clsx('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', tones[s] ?? 'bg-gold-50 text-gold-700 ring-gold-200')}>
      {children ?? statusLabels[s] ?? s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
    </span>
  );
}

// ---------------------------------------------------------------- States
export const Spinner = ({ label = 'Loading…' }: { label?: string }) => (
  <div className="flex items-center justify-center gap-2 py-12 text-sm text-navy-400"><Loader2 className="h-5 w-5 animate-spin text-gold-500" />{label}</div>
);
export const Empty = ({ title = 'Nothing here yet', children }: { title?: string; children?: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 py-12 text-center text-navy-400"><Inbox className="h-8 w-8 text-navy-200" /><p className="font-medium text-navy-500">{title}</p>{children}</div>
);
export const ErrorBox = ({ error }: { error: unknown }) => (
  <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error instanceof Error ? error.message : String(error)}</div>
);
export const Denied = () => (
  <div className="card flex flex-col items-center gap-2 p-12 text-center"><Lock className="h-8 w-8 text-gold-500" /><h2 className="text-xl font-semibold">Access restricted</h2><p className="text-sm text-navy-400">Your role does not include permission for this area. Contact a Super Admin if you need access.</p></div>
);
export const Notice = ({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) => (
  <div className={clsx('rounded-md border p-3 text-sm', tone === 'warn' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-navy-100 bg-navy-50 text-navy-700')}>{children}</div>
);

// ---------------------------------------------------------------- Modal
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-navy-900/50 p-4 sm:p-8" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={clsx('card w-full', wide ? 'max-w-4xl' : 'max-w-lg')}>
        <header className="flex items-center justify-between border-b border-navy-100 px-5 py-3">
          <h2 className="font-sans text-base font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-navy-50"><X className="h-4 w-4" /></button>
        </header>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Prompt dialog (confirm with optional remarks)
type PromptOpts = { title: string; message?: string; confirmLabel?: string; requireText?: boolean; textLabel?: string; danger?: boolean };
type PromptCtx = (o: PromptOpts) => Promise<string | null>;
const PromptContext = createContext<PromptCtx>(() => Promise.resolve(null));
export function PromptProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(PromptOpts & { resolve: (v: string | null) => void }) | null>(null);
  const [text, setText] = useState('');
  const ask = useCallback<PromptCtx>((o) => new Promise((resolve) => { setText(''); setState({ ...o, resolve }); }), []);
  const close = (v: string | null) => { state?.resolve(v); setState(null); };
  return (
    <PromptContext.Provider value={ask}>
      {children}
      <Modal open={!!state} onClose={() => close(null)} title={state?.title ?? ''}>
        {state?.message && <p className="mb-4 text-sm text-navy-600">{state.message}</p>}
        {(state?.requireText || state?.textLabel) && (
          <Field label={state.textLabel ?? 'Remarks'} required={state.requireText}><Textarea value={text} onChange={(e) => setText(e.target.value)} autoFocus /></Field>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => close(null)}>Cancel</Button>
          <Button variant={state?.danger ? 'danger' : 'primary'} disabled={!!state?.requireText && !text.trim()} onClick={() => close(text)}>{state?.confirmLabel ?? 'Confirm'}</Button>
        </div>
      </Modal>
    </PromptContext.Provider>
  );
}
// eslint-disable-next-line react-refresh/only-export-components
export const usePrompt = () => useContext(PromptContext);

// ---------------------------------------------------------------- Toasts
type Toast = { id: number; kind: 'success' | 'error'; text: string };
const ToastContext = createContext<(kind: Toast['kind'], text: string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, kind, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 5000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={clsx('flex items-start gap-2 rounded-lg p-3 text-sm text-white shadow-lg', t.kind === 'success' ? 'bg-navy-800' : 'bg-red-700')}>
            {t.kind === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-gold-300" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}{t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const push = useContext(ToastContext);
  return { success: (t: string) => push('success', t), error: (e: unknown) => push('error', e instanceof Error ? e.message : String(e)) };
}

// ---------------------------------------------------------------- Data table
export type Col<T> = { key: string; label: string; render?: (row: T) => ReactNode; className?: string };
export function DataTable<T extends { id?: string | number }>({ columns, rows, loading, error, empty, onRowClick }: { columns: Col<T>[]; rows?: T[]; loading?: boolean; error?: unknown; empty?: string; onRowClick?: (r: T) => void }) {
  if (error) return <ErrorBox error={error} />;
  if (loading) return <Spinner />;
  if (!rows?.length) return <Empty title={empty} />;
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead><tr className="border-b border-navy-100 text-left text-xs uppercase tracking-wide text-navy-400">
          {columns.map((c) => <th key={c.key} className={clsx('whitespace-nowrap px-5 py-2 font-semibold', c.className)}>{c.label}</th>)}
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={(r.id as string) ?? i} onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={clsx('border-b border-navy-50 last:border-0', onRowClick && 'cursor-pointer hover:bg-gold-50/50')}>
              {columns.map((c) => <td key={c.key} className={clsx('px-5 py-2.5 align-top', c.className)}>{c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '—')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="mt-4 flex items-center justify-between text-xs text-navy-400">
      <span>{total.toLocaleString()} record{total === 1 ? '' : 's'}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" disabled={page <= 0} onClick={() => onPage(page - 1)}>Previous</Button>
        <span>Page {page + 1} of {pages}</span>
        <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}
export function Tabs({ tabs, value, onChange }: { tabs: { value: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="mb-4 flex flex-wrap gap-1 border-b border-navy-100" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
          className={clsx('-mb-px border-b-2 px-4 py-2 text-sm font-medium', value === t.value ? 'border-gold-500 text-navy-800' : 'border-transparent text-navy-400 hover:text-navy-700')}>{t.label}</button>
      ))}
    </div>
  );
}
export function DL({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.map(([k, v]) => <div key={k}><dt className="text-xs uppercase tracking-wide text-navy-400">{k}</dt><dd className="mt-0.5 break-words text-navy-800">{v || '—'}</dd></div>)}
    </dl>
  );
}
