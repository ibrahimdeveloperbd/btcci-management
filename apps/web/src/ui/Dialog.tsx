import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

// Accessible modal built on the native <dialog> element: focus is trapped
// by the browser, Escape closes it, and focus returns to the opener.
export function Dialog(props: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel: string;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (props.open && !el.open) {
      if (typeof el.showModal === "function") el.showModal();
      else el.setAttribute("open", "");
    } else if (!props.open && el.open) {
      if (typeof el.close === "function") el.close();
      else el.removeAttribute("open");
    }
  }, [props.open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={props.description ? descId : undefined}
      onCancel={(e) => { e.preventDefault(); props.onClose(); }}
      className={`w-[calc(100%-2rem)] ${props.wide ? "max-w-2xl" : "max-w-lg"} rounded-lg p-0 shadow-xl backdrop:bg-slate-900/40`}
    >
      {props.open && (
        <div className="flex max-h-[85vh] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 id={titleId} className="text-base font-semibold text-slate-900">{props.title}</h2>
              {props.description && <p id={descId} className="mt-1 text-sm text-slate-600">{props.description}</p>}
            </div>
            <button type="button" onClick={props.onClose} aria-label={props.closeLabel}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-500">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </header>
          <div className="overflow-y-auto px-5 py-4">{props.children}</div>
          {props.footer && <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">{props.footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
