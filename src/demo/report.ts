import type { InvoiceRecord } from './seed.js';

const ALLOWED_REPORT_TYPES = new Set([
  'Monthly expense report',
  'Supplier comparison',
  'Financial leakage',
  'GST summary',
  'Purchase report',
  'Executive summary',
]);

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

function orAll(value: string): string {
  return value || 'all dates';
}

export function generateDemoReport(
  invoices: InvoiceRecord[],
  input: { type?: unknown; date_from?: unknown; date_to?: unknown }
): { title: string; markdown: string } {
  const type = typeof input.type === 'string' ? input.type : '';
  const dateFrom = typeof input.date_from === 'string' ? input.date_from : '';
  const dateTo = typeof input.date_to === 'string' ? input.date_to : '';

  if (!ALLOWED_REPORT_TYPES.has(type)) {
    throw new Error('Unsupported report type');
  }
  for (const val of [dateFrom, dateTo]) {
    if (val !== '' && !isValidIsoDate(val)) {
      throw new Error('Invalid date range');
    }
  }
  if (dateFrom !== '' && dateTo !== '' && dateFrom > dateTo) {
    throw new Error('Invalid date range');
  }

  let count = 0;
  let total = 0;
  let tax = 0;
  let loss = 0;
  let flags = 0;
  const group = new Map<string, number>();

  for (const inv of invoices) {
    const date = inv.invoice_date || '';
    if ((dateFrom !== '' && date < dateFrom) || (dateTo !== '' && date > dateTo)) {
      continue;
    }
    const amount = Number(inv.financials?.grand_total || 0);
    count++;
    total += amount;
    tax +=
      Number(inv.financials?.cgst || 0) +
      Number(inv.financials?.sgst || 0) +
      Number(inv.financials?.igst || 0);
    loss += Number(inv.audit?.potential_loss || 0);
    if (inv.audit?.status !== 'verified') {
      flags++;
    }
    const key =
      type === 'Monthly expense report' && date.length >= 7
        ? date.slice(0, 7)
        : inv.supplier?.name || 'Unknown';
    group.set(key, (group.get(key) || 0) + amount);
  }

  const lines: string[] = [
    `# ${type} — synthetic demo`,
    '',
    `Date range: ${orAll(dateFrom)} to ${orAll(dateTo)}`,
    '',
    `Invoice count: ${count}`,
    '',
    `Recorded value: ₹${total.toFixed(2)}`,
    '',
    `Recorded tax: ₹${tax.toFixed(2)}`,
    '',
    `Flagged invoices: ${flags}`,
    '',
    `Potential loss: ₹${loss.toFixed(2)}`,
  ];

  if (type === 'Supplier comparison' || type === 'Monthly expense report') {
    lines.push('', '| Group | Recorded value |', '| --- | ---: |');
    const keys = Array.from(group.keys()).sort();
    for (const k of keys) {
      const safeKey = k.replaceAll('|', '\\|');
      lines.push(`| ${safeKey} | ₹${(group.get(k) || 0).toFixed(2)} |`);
    }
  }

  lines.push('', 'Synthetic demo data only; not financial advice.');
  return {
    title: `${type} — synthetic demo`,
    markdown: `${lines.join('\n')}\n`,
  };
}
