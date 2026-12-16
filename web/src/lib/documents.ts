// PDF documents: invoice, money receipt, membership card, membership certificate.
import { bdt, fmtDate } from './format';

const NAVY: [number, number, number] = [24, 38, 61];
const GOLD: [number, number, number] = [155, 116, 44];
const ORG = 'Bangladesh Thai Chamber of Commerce & Industry';

type Item = { description: string; amount: number | string; period_year?: number | null };
type Member = { name?: string; company?: string; membership_number?: string | null; address?: string | null; email?: string | null; phone?: string | null };

async function base(orientation: 'portrait' | 'landscape' = 'portrait', format: string | number[] = 'a4') {
  const { jsPDF } = await import('jspdf');
  return new jsPDF({ orientation, format: format as never, unit: 'mm' });
}

function header(doc: import('jspdf').jsPDF, title: string, number: string) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...NAVY); doc.rect(0, 0, w, 30, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('times', 'bold'); doc.setFontSize(16); doc.text('BTCCI', 14, 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(ORG, 14, 21);
  doc.setFillColor(...GOLD); doc.rect(0, 30, w, 1.5, 'F');
  doc.setTextColor(...NAVY); doc.setFont('times', 'bold'); doc.setFontSize(18); doc.text(title, w - 14, 45, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(number, w - 14, 51, { align: 'right' });
}

export async function invoicePdf(inv: { invoice_number: string; issue_date: string; due_date: string; status: string; total_amount: number; paid_amount: number; snapshot: { member?: Member; items?: Item[] } }, terms?: string) {
  const doc = await base();
  const autoTable = (await import('jspdf-autotable')).default;
  header(doc, 'INVOICE', inv.invoice_number);
  const m = inv.snapshot?.member ?? {};
  doc.setFontSize(10); doc.setTextColor(60, 60, 60);
  doc.text(['Billed to:', m.company ?? '', m.name ?? '', `Membership No: ${m.membership_number ?? 'Pending'}`, m.address ?? ''].filter(Boolean) as string[], 14, 45);
  doc.text([`Issue date: ${fmtDate(inv.issue_date)}`, `Due date: ${fmtDate(inv.due_date)}`, `Status: ${inv.status.replace('_', ' ').toUpperCase()}`], 14, 78);
  autoTable(doc, {
    startY: 95, head: [['Description', 'Amount (BDT)']],
    body: (inv.snapshot?.items ?? []).map((i) => [i.description, Number(i.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })]),
    foot: [['Total', Number(inv.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })],
           ['Paid', Number(inv.paid_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })],
           ['Balance due', (Number(inv.total_amount) - Number(inv.paid_amount)).toLocaleString('en-IN', { minimumFractionDigits: 2 })]],
    headStyles: { fillColor: NAVY }, footStyles: { fillColor: [244, 234, 213], textColor: NAVY }, columnStyles: { 1: { halign: 'right' } },
  });
  if (terms) { doc.setFontSize(9); doc.text(doc.splitTextToSize(terms, 180), 14, 270); }
  doc.save(`${inv.invoice_number}.pdf`);
}

export async function receiptPdf(r: { receipt_number: string; amount: number; issued_at: string; snapshot: { invoice_number?: string; member?: Member; method?: string; reference_no?: string | null; payment_date?: string; received_by?: string; balance_after?: number } }) {
  const doc = await base('portrait', [148, 210]);
  const w = doc.internal.pageSize.getWidth();
  header(doc, 'MONEY RECEIPT', r.receipt_number);
  const s = r.snapshot; const m = s.member ?? {};
  doc.setFontSize(10); doc.setTextColor(40, 40, 40);
  const lines: [string, string][] = [
    ['Received from', `${m.company ?? ''}`], ['Representative', m.name ?? ''], ['Membership No', m.membership_number ?? '—'],
    ['Against invoice', s.invoice_number ?? ''], ['Amount', bdt(r.amount)], ['Payment method', (s.method ?? '').replace('_', ' ')],
    ['Reference', s.reference_no ?? '—'], ['Payment date', fmtDate(s.payment_date)], ['Balance after payment', bdt(s.balance_after ?? 0)],
    ['Received by', s.received_by ?? ''],
  ];
  let y = 62;
  lines.forEach(([k, v]) => { doc.setFont('helvetica', 'bold'); doc.text(k, 12, y); doc.setFont('helvetica', 'normal'); doc.text(String(v), 62, y); y += 8; });
  doc.setDrawColor(...GOLD); doc.line(12, y + 6, w - 12, y + 6);
  doc.setFontSize(8); doc.text('This is a system-generated receipt and is valid without signature.', 12, y + 12);
  doc.save(`${r.receipt_number}.pdf`);
}

export async function membershipCardPdf(m: { full_name: string; company_name: string; membership_number: string; category_code: string; valid_until?: string | null }) {
  const doc = await base('landscape', [54, 86]);
  doc.setFillColor(...NAVY); doc.rect(0, 0, 86, 54, 'F');
  doc.setFillColor(...GOLD); doc.rect(0, 44, 86, 1, 'F');
  doc.setTextColor(...GOLD); doc.setFont('times', 'bold'); doc.setFontSize(12); doc.text('BTCCI', 5, 9);
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal'); doc.setFontSize(5); doc.text(ORG, 5, 13);
  doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.text(m.full_name, 5, 24, { maxWidth: 76 });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.text(m.company_name, 5, 29, { maxWidth: 76 });
  doc.setTextColor(...GOLD); doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.text(m.membership_number, 5, 39);
  doc.setTextColor(255, 255, 255); doc.setFontSize(6); doc.setFont('helvetica', 'normal');
  doc.text(`${m.category_code.toUpperCase()} MEMBER`, 81, 39, { align: 'right' });
  doc.text(`Valid until ${fmtDate(m.valid_until)}`, 5, 50);
  doc.save(`${m.membership_number}-card.pdf`);
}

export async function certificatePdf(m: { full_name: string; company_name: string; membership_number: string; category_code: string; joined_on?: string | null; valid_until?: string | null }) {
  const doc = await base('landscape');
  const w = doc.internal.pageSize.getWidth(); const h = doc.internal.pageSize.getHeight();
  doc.setDrawColor(...NAVY); doc.setLineWidth(3); doc.rect(8, 8, w - 16, h - 16);
  doc.setDrawColor(...GOLD); doc.setLineWidth(0.8); doc.rect(13, 13, w - 26, h - 26);
  doc.setTextColor(...NAVY); doc.setFont('times', 'bold'); doc.setFontSize(30); doc.text('Certificate of Membership', w / 2, 48, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.text(ORG, w / 2, 58, { align: 'center' });
  doc.setFontSize(12); doc.text('This is to certify that', w / 2, 80, { align: 'center' });
  doc.setFont('times', 'bold'); doc.setFontSize(24); doc.setTextColor(...GOLD); doc.text(m.company_name, w / 2, 95, { align: 'center' });
  doc.setTextColor(...NAVY); doc.setFont('helvetica', 'normal'); doc.setFontSize(12);
  doc.text(`represented by ${m.full_name}`, w / 2, 105, { align: 'center' });
  doc.text(`is a ${m.category_code.charAt(0).toUpperCase() + m.category_code.slice(1)} Member of the Chamber, Membership No. ${m.membership_number}`, w / 2, 117, { align: 'center' });
  doc.text(`Member since ${fmtDate(m.joined_on)} · Valid until ${fmtDate(m.valid_until)}`, w / 2, 127, { align: 'center' });
  doc.line(40, 170, 110, 170); doc.line(w - 110, 170, w - 40, 170);
  doc.setFontSize(10); doc.text('Secretary General', 75, 176, { align: 'center' }); doc.text('President', w - 75, 176, { align: 'center' });
  doc.save(`${m.membership_number}-certificate.pdf`);
}
