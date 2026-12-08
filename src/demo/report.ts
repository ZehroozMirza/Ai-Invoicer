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

function formatCur(amount: number, currency: string): string {
  const cur = /^[A-Z]{3}$/.test(currency) ? currency : 'INR';
  const symMap: Record<string, string> = {
    INR: '₹',
    USD: '$',
    EUR: '€',
    GBP: '£',
    AED: 'AED ',
  };
  const prefix = symMap[cur] ?? `${cur} `;
  return `${prefix}${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function invoiceTax(inv: InvoiceRecord): number {
  const hasGst =
    inv.financials?.cgst != null ||
    inv.financials?.sgst != null ||
    inv.financials?.igst != null;
  if (hasGst) {
    return (
      Number(inv.financials?.cgst || 0) +
      Number(inv.financials?.sgst || 0) +
      Number(inv.financials?.igst || 0)
    );
  }
  return Number(inv.financials?.tax_amount || 0);
}

export interface GeneratedReport {
  title: string;
  markdown: string;
  summary: {
    invoiceCount: number;
    flaggedCount: number;
    paidCount: number;
    pendingCount: number;
    currencies: Array<{
      currency: string;
      count: number;
      total: number;
      tax: number;
      potentialLoss: number;
    }>;
  };
  columns: string[];
  rows: string[][];
}

export function generateDemoReport(
  invoices: InvoiceRecord[],
  input: { type?: unknown; date_from?: unknown; date_to?: unknown; is_live?: boolean }
): GeneratedReport {
  const type = typeof input.type === 'string' ? input.type : 'Executive summary';
  const dateFrom = typeof input.date_from === 'string' ? input.date_from : '';
  const dateTo = typeof input.date_to === 'string' ? input.date_to : '';
  const isLive = Boolean(input.is_live);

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

  const scoped = invoices.filter((inv) => {
    const date = inv.invoice_date || '';
    if (dateFrom !== '' && date < dateFrom) return false;
    if (dateTo !== '' && date > dateTo) return false;
    return true;
  });

  const byCurrency = new Map<
    string,
    { currency: string; count: number; total: number; tax: number; potentialLoss: number }
  >();
  let flaggedCount = 0;
  let paidCount = 0;
  let pendingCount = 0;

  for (const inv of scoped) {
    const cur = inv.currency || 'INR';
    const curEntry = byCurrency.get(cur) || {
      currency: cur,
      count: 0,
      total: 0,
      tax: 0,
      potentialLoss: 0,
    };
    curEntry.count += 1;
    curEntry.total += Number(inv.financials?.grand_total || 0);
    curEntry.tax += invoiceTax(inv);
    if (inv.audit?.status !== 'verified') {
      flaggedCount += 1;
      curEntry.potentialLoss += Number(inv.audit?.potential_loss || 0);
    }
    if (inv.payment?.status === 'paid') paidCount += 1;
    else if (inv.payment?.status === 'pending') pendingCount += 1;
    byCurrency.set(cur, curEntry);
  }

  const currencies = Array.from(byCurrency.values());
  const modeLabel = isLive ? 'Live Workspace' : 'Preview Demo Dataset';
  const title = `${type} — ${modeLabel}`;

  const lines: string[] = [
    `# ${title}`,
    '',
    `Date range: ${orAll(dateFrom)} to ${orAll(dateTo)}`,
    `Invoices included: ${scoped.length} (${flaggedCount} flagged, ${paidCount} paid, ${pendingCount} pending)`,
  ];

  if (currencies.length > 0) {
    lines.push('', '## Currency Totals');
    for (const c of currencies) {
      lines.push(
        `- **${c.currency}** (${c.count} invoices): Spend ${formatCur(c.total, c.currency)} · Tax ${formatCur(c.tax, c.currency)} · Flagged exposure ${formatCur(c.potentialLoss, c.currency)}`
      );
    }
  } else {
    lines.push('', 'No invoices matched the selected workspace or date range.');
  }

  let columns: string[] = [];
  let rows: string[][] = [];

  if (type === 'Monthly expense report') {
    const monthly = new Map<
      string,
      { month: string; currency: string; count: number; spend: number; tax: number; flagged: number }
    >();
    for (const inv of scoped) {
      const m = inv.invoice_date?.slice(0, 7) || 'Unknown';
      const cur = inv.currency || 'INR';
      const key = `${m}|${cur}`;
      const entry = monthly.get(key) || {
        month: m,
        currency: cur,
        count: 0,
        spend: 0,
        tax: 0,
        flagged: 0,
      };
      entry.count += 1;
      entry.spend += Number(inv.financials?.grand_total || 0);
      entry.tax += invoiceTax(inv);
      if (inv.audit?.status !== 'verified') entry.flagged += 1;
      monthly.set(key, entry);
    }
    columns = ['Month', 'Currency', 'Invoices', 'Spend', 'Tax', 'Flagged'];
    rows = Array.from(monthly.values())
      .sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency))
      .map((r) => [
        r.month,
        r.currency,
        String(r.count),
        formatCur(r.spend, r.currency),
        formatCur(r.tax, r.currency),
        String(r.flagged),
      ]);
  } else if (type === 'Supplier comparison') {
    const supMap = new Map<
      string,
      { name: string; currency: string; count: number; spend: number; flagged: number }
    >();
    for (const inv of scoped) {
      const name = inv.supplier?.name || 'Unknown';
      const cur = inv.currency || 'INR';
      const key = `${name}|${cur}`;
      const entry = supMap.get(key) || { name, currency: cur, count: 0, spend: 0, flagged: 0 };
      entry.count += 1;
      entry.spend += Number(inv.financials?.grand_total || 0);
      if (inv.audit?.status !== 'verified') entry.flagged += 1;
      supMap.set(key, entry);
    }
    columns = ['Supplier', 'Currency', 'Invoices', 'Total Spend', 'Avg Invoice', 'Flagged'];
    rows = Array.from(supMap.values())
      .sort((a, b) => b.spend - a.spend)
      .map((s) => [
        s.name,
        s.currency,
        String(s.count),
        formatCur(s.spend, s.currency),
        formatCur(s.spend / s.count, s.currency),
        String(s.flagged),
      ]);
  } else if (type === 'Financial leakage') {
    const flaggedList = scoped.filter((inv) => inv.audit?.status !== 'verified');
    columns = ['Invoice #', 'Supplier', 'Status', 'Grand Total', 'Potential Loss', 'Primary Finding'];
    rows = flaggedList.map((inv) => [
      inv.invoice_number,
      inv.supplier?.name || 'Unknown',
      (inv.audit?.status || 'review').toUpperCase(),
      formatCur(Number(inv.financials?.grand_total || 0), inv.currency),
      formatCur(Number(inv.audit?.potential_loss || 0), inv.currency),
      inv.audit?.findings?.filter(Boolean)[0] || 'Flagged for manual verification',
    ]);
  } else if (type === 'GST summary') {
    columns = ['Invoice #', 'Supplier', 'GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST / Tax', 'Total'];
    rows = scoped.map((inv) => {
      const cur = inv.currency || 'INR';
      const cgst = Number(inv.financials?.cgst || 0);
      const sgst = Number(inv.financials?.sgst || 0);
      const igstOrTax =
        inv.financials?.igst != null
          ? Number(inv.financials.igst)
          : cgst === 0 && sgst === 0
            ? Number(inv.financials?.tax_amount || 0)
            : 0;
      const taxable =
        inv.financials?.taxable_amount ??
        inv.financials?.subtotal ??
        Math.max(0, Number(inv.financials?.grand_total || 0) - invoiceTax(inv));
      return [
        inv.invoice_number,
        inv.supplier?.name || 'Unknown',
        inv.supplier?.gstin || '—',
        formatCur(Number(taxable || 0), cur),
        formatCur(cgst, cur),
        formatCur(sgst, cur),
        formatCur(igstOrTax, cur),
        formatCur(Number(inv.financials?.grand_total || 0), cur),
      ];
    });
  } else if (type === 'Purchase report') {
    columns = ['Date', 'Invoice #', 'Supplier', 'Source', 'Payment', 'Audit', 'Total'];
    rows = [...scoped]
      .sort((a, b) => (b.invoice_date || '').localeCompare(a.invoice_date || ''))
      .map((inv) => [
        inv.invoice_date,
        inv.invoice_number,
        inv.supplier?.name || 'Unknown',
        inv.source,
        inv.payment?.status || 'unknown',
        inv.audit?.status || 'review',
        formatCur(Number(inv.financials?.grand_total || 0), inv.currency),
      ]);
  } else {
    // Executive summary
    const supMap = new Map<string, { name: string; currency: string; count: number; spend: number }>();
    for (const inv of scoped) {
      const name = inv.supplier?.name || 'Unknown';
      const cur = inv.currency || 'INR';
      const key = `${name}|${cur}`;
      const entry = supMap.get(key) || { name, currency: cur, count: 0, spend: 0 };
      entry.count += 1;
      entry.spend += Number(inv.financials?.grand_total || 0);
      supMap.set(key, entry);
    }
    columns = ['Top Supplier', 'Currency', 'Invoices', 'Total Spend'];
    rows = Array.from(supMap.values())
      .sort((a, b) => b.spend - a.spend)
      .slice(0, 8)
      .map((s) => [s.name, s.currency, String(s.count), formatCur(s.spend, s.currency)]);
  }

  if (columns.length > 0 && rows.length > 0) {
    lines.push('', `## ${type} Breakdown`);
    lines.push(`| ${columns.join(' | ')} |`);
    lines.push(`| ${columns.map(() => '---').join(' | ')} |`);
    for (const row of rows) {
      const safeRow = row.map((cell) => cell.replaceAll('|', '\\|').replaceAll('\n', ' '));
      lines.push(`| ${safeRow.join(' | ')} |`);
    }
  }

  lines.push(
    '',
    isLive
      ? '_Generated from your authenticated AuditGuard AI workspace. Verify flagged items against original documents._'
      : '_Generated from preview sample data. Sign in to generate reports from your live uploaded invoices._'
  );

  return {
    title,
    markdown: `${lines.join('\n')}\n`,
    summary: {
      invoiceCount: scoped.length,
      flaggedCount,
      paidCount,
      pendingCount,
      currencies,
    },
    columns,
    rows,
  };
}
