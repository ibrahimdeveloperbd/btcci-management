export const bdt = (n: number | string | null | undefined) =>
  'BDT ' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtDate = (d?: string | null) =>
  d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const fmtDateTime = (d?: string | null) =>
  d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export const titleCase = (s?: string | null) =>
  (s ?? '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

/** Membership year helpers (year ends 31 Dec). */
export const yearEnd = (y: number) => `${y}-12-31`;
export function isCurrentYearCovered(validUntil?: string | null, today = new Date()) {
  if (!validUntil) return false;
  return validUntil >= yearEnd(today.getFullYear());
}
/** Years a member would cover by paying `years` more, mirroring app.member_next_uncovered_year. */
export function coverageAfterPayment(validUntil: string | null, years: number, today = new Date()) {
  const current = today.getFullYear();
  const lastCovered = validUntil ? Number(validUntil.slice(0, 4)) : current - 1;
  const start = Math.max(current, lastCovered + 1);
  return { start, end: start + years - 1, validUntil: yearEnd(start + years - 1) };
}
export function smsSegments(body: string) {
  // eslint-disable-next-line no-control-regex
  const unicode = /[^\x00-\x7F]/.test(body);
  const len = [...body].length;
  if (unicode) return Math.max(1, Math.ceil(len / (len <= 70 ? 70 : 67)));
  return Math.max(1, Math.ceil(len / (len <= 160 ? 160 : 153)));
}
