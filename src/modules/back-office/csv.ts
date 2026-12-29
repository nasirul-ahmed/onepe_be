import type { FastifyReply } from 'fastify';

/**
 * Minimal RFC 4180 CSV for CMS exports. Text cells that a spreadsheet would run as a formula (starting with
 * = + - @, tab or carriage return) get a leading apostrophe; numbers are written as numbers.
 */
export function toCsv<T>(rows: T[], columns: { header: string; value: (row: T) => unknown }[]): string {
  const lines = [columns.map((c) => cell(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => cell(c.value(row))).join(','));
  // BOM so Excel opens UTF-8 (₹, names) correctly.
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Integer paise → `1234.50` (rupees, two decimals) for spreadsheets. Integer maths: no float rounding. */
export function paiseToRupeesText(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function csvHeaders(reply: FastifyReply, name: string, truncated: boolean) {
  const stamp = new Date().toISOString().slice(0, 10);
  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', `attachment; filename="onepe-${name}-${stamp}.csv"`);
  // The admin app warns when the export hit the row cap.
  reply.header('X-Export-Truncated', String(truncated));
  reply.header('Cache-Control', 'no-store');
}
