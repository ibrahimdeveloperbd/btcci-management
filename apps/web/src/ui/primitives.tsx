// Dependency-free UI primitives (no imports from core or modules).
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variants: Record<Variant, string> = {
  primary: "bg-brand-accent text-brand-accent-contrast hover:opacity-90 focus-visible:outline-brand-accent",
  secondary: "bg-white text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-visible:outline-slate-500",
  danger: "bg-red-600 text-white hover:bg-red-700 focus-visible:outline-red-600",
  ghost: "text-slate-700 hover:bg-slate-100 focus-visible:outline-slate-500",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "px-2.5 py-1.5 text-sm" : "px-4 py-2 text-sm",
        variants[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

const fieldBase =
  "block w-full rounded-md border-0 px-3 py-2 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 " +
  "placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-brand-accent disabled:bg-slate-100 " +
  "aria-[invalid=true]:ring-red-500";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest }, ref,
) {
  return <input ref={ref} className={cx(fieldBase, className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest }, ref,
) {
  return <textarea ref={ref} className={cx(fieldBase, className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest }, ref,
) {
  return <select ref={ref} className={cx(fieldBase, "pr-8", className)} {...rest}>{children}</select>;
});

export function Field(props: {
  id: string; label: ReactNode; error?: string; hint?: ReactNode; required?: boolean; children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={props.id} className="block text-sm font-medium text-slate-700">
        {props.label}
        {props.required && <span className="ml-0.5 text-red-600" aria-hidden>*</span>}
      </label>
      {props.children}
      {props.hint && !props.error && <p id={`${props.id}-hint`} className="text-xs text-slate-500">{props.hint}</p>}
      {props.error && <p id={`${props.id}-error`} role="alert" className="text-xs text-red-600">{props.error}</p>}
    </div>
  );
}

export function Card(props: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cx("rounded-lg bg-white shadow-sm ring-1 ring-slate-200", props.className)}>
      {(props.title || props.actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          {props.title && <h2 className="text-sm font-semibold text-slate-900">{props.title}</h2>}
          {props.actions}
        </header>
      )}
      <div className={props.padded === false ? "" : "p-5"}>{props.children}</div>
    </section>
  );
}

const tones = {
  gray: "bg-slate-100 text-slate-700 ring-slate-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
  brand: "bg-brand/10 text-brand ring-brand/20",
} as const;
export type Tone = keyof typeof tones;

export function Badge(props: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={props.title} className={cx(
      "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", tones[props.tone ?? "gray"],
    )}>
      {props.children}
    </span>
  );
}

export function PageHeader(props: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{props.title}</h1>
        {props.subtitle && <p className="mt-1 max-w-3xl text-sm text-slate-600">{props.subtitle}</p>}
      </div>
      {props.actions && <div className="flex flex-wrap gap-2">{props.actions}</div>}
    </div>
  );
}

export function Skeleton(props: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded bg-slate-200", props.className ?? "h-4 w-full")} />;
}

export function LoadingBlock(props: { label: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{props.label}</span>
      {Array.from({ length: props.rows ?? 4 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  );
}

export function Alert(props: { tone?: "info" | "warning" | "error" | "success"; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const tone = props.tone ?? "info";
  const styles = {
    info: "bg-sky-50 text-sky-900 ring-sky-200",
    warning: "bg-amber-50 text-amber-900 ring-amber-200",
    error: "bg-red-50 text-red-900 ring-red-200",
    success: "bg-emerald-50 text-emerald-900 ring-emerald-200",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("flex flex-wrap items-start justify-between gap-3 rounded-md px-4 py-3 text-sm ring-1 ring-inset", styles)}>
      <div>
        {props.title && <p className="font-medium">{props.title}</p>}
        {props.children && <div className={props.title ? "mt-1" : ""}>{props.children}</div>}
      </div>
      {props.action}
    </div>
  );
}

export function EmptyState(props: { icon?: ReactNode; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {props.icon && <div className="mb-3 text-slate-400">{props.icon}</div>}
      <p className="text-sm font-medium text-slate-900">{props.title}</p>
      {props.body && <p className="mt-1 max-w-md text-sm text-slate-500">{props.body}</p>}
      {props.action && <div className="mt-4">{props.action}</div>}
    </div>
  );
}

export function Kpi(props: { label: ReactNode; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rounded-lg bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{props.label}</p>
        {props.icon && <span className="text-slate-400">{props.icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-semibold text-slate-900">{props.value}</p>
      {props.hint && <p className="mt-1 text-xs text-slate-500">{props.hint}</p>}
    </div>
  );
}
