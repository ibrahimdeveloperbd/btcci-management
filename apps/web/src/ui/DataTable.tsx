import type { ReactNode } from "react";
import { cx } from "./primitives";

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Hide on small screens (row stays readable in the stacked mobile view). */
  hideOnMobile?: boolean;
}

// Responsive table: a real <table> from md upwards, stacked cards below.
export function DataTable<T>(props: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  caption: string;
  empty?: ReactNode;
}) {
  if (props.rows.length === 0 && props.empty) return <>{props.empty}</>;
  return (
    <div>
      <table className="hidden w-full text-left text-sm md:table">
        <caption className="sr-only">{props.caption}</caption>
        <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            {props.columns.map((c) => (
              <th key={c.key} scope="col" className={cx("px-4 py-2.5 font-medium", c.className)}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {props.rows.map((row) => (
            <tr key={props.rowKey(row)} className="hover:bg-slate-50">
              {props.columns.map((c) => (
                <td key={c.key} className={cx("px-4 py-3 align-top text-slate-700", c.className)}>{c.cell(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-slate-100 md:hidden" aria-label={props.caption}>
        {props.rows.map((row) => (
          <li key={props.rowKey(row)} className="space-y-1.5 px-4 py-3 text-sm">
            {props.columns.filter((c) => !c.hideOnMobile).map((c) => (
              <div key={c.key} className="flex justify-between gap-4">
                <span className="text-slate-500">{c.header}</span>
                <span className="text-right text-slate-800">{c.cell(row)}</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Pagination(props: {
  page: number; pageSize: number; total: number; onPage: (page: number) => void;
  labels: { previous: string; next: string; showing: string };
}) {
  const pages = Math.max(1, Math.ceil(props.total / props.pageSize));
  if (props.total <= props.pageSize) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm">
      <p className="text-slate-600">{props.labels.showing}</p>
      <div className="flex gap-2">
        <button type="button" disabled={props.page <= 1} onClick={() => props.onPage(props.page - 1)}
          className="rounded-md px-3 py-1.5 ring-1 ring-slate-300 disabled:opacity-40">{props.labels.previous}</button>
        <button type="button" disabled={props.page >= pages} onClick={() => props.onPage(props.page + 1)}
          className="rounded-md px-3 py-1.5 ring-1 ring-slate-300 disabled:opacity-40">{props.labels.next}</button>
      </div>
    </nav>
  );
}
