export type Column<T> = { key: string; label: string; value?: (row: T) => unknown };

function cell<T>(row: T, c: Column<T>) {
  const v = c.value ? c.value(row) : (row as Record<string, unknown>)[c.key];
  return v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : (v as string | number);
}

export async function exportExcel<T>(filename: string, columns: Column<T>[], rows: T[], sheet = 'Data') {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BTCCI Management System';
  const ws = wb.addWorksheet(sheet);
  ws.columns = columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(12, c.label.length + 4) }));
  rows.forEach((r) => ws.addRow(Object.fromEntries(columns.map((c) => [c.key, cell(r, c)]))));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF18263D' } };
  const buf = await wb.xlsx.writeBuffer();
  download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${filename}.xlsx`);
}

export async function exportPdf<T>(filename: string, title: string, columns: Column<T>[], rows: T[]) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' });
  doc.setFontSize(14); doc.setTextColor(24, 38, 61);
  doc.text('Bangladesh Thai Chamber of Commerce & Industry', 14, 14);
  doc.setFontSize(11); doc.setTextColor(155, 116, 44); doc.text(title, 14, 21);
  autoTable(doc, {
    startY: 26, head: [columns.map((c) => c.label)], body: rows.map((r) => columns.map((c) => String(cell(r, c)))),
    styles: { fontSize: 8 }, headStyles: { fillColor: [24, 38, 61] },
  });
  doc.save(`${filename}.pdf`);
}

/** Parses the first worksheet of an .xlsx or a .csv file into objects keyed by header row. */
export async function parseSpreadsheet(file: File): Promise<Record<string, string>[]> {
  const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (file.name.toLowerCase().endsWith('.csv')) {
    const text = await file.text();
    const lines = parseCsv(text);
    const [header, ...body] = lines;
    return body.filter((l) => l.some((v) => v.trim())).map((l) => Object.fromEntries(header.map((h, i) => [norm(h), (l[i] ?? '').trim()])));
  }
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  const headers: string[] = [];
  const rows: Record<string, string>[] = [];
  ws.eachRow((row, n) => {
    const vals = (row.values as unknown[]).slice(1).map((v) => {
      if (v == null) return '';
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      if (typeof v === 'object' && v && 'text' in v) return String((v as { text: string }).text);
      if (typeof v === 'object' && v && 'result' in v) return String((v as { result: unknown }).result ?? '');
      return String(v);
    });
    if (n === 1) vals.forEach((h) => headers.push(norm(h)));
    else if (vals.some((v) => v.trim())) rows.push(Object.fromEntries(headers.map((h, i) => [h, (vals[i] ?? '').trim()])));
  });
  return rows;
}

export function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out;
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
