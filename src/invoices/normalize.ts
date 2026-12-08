const CURRENCY_RE = /^[A-Z]{3}$/;
const FORMATTED_AMOUNT_RE = /^-?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]{1,6})?$/;

const AMOUNT_FIELDS = new Set([
  'unit_price',
  'unit_price_incl_tax',
  'tax_amount',
  'discount',
  'taxable_value',
  'cgst',
  'sgst',
  'igst',
  'cess',
  'total',
  'subtotal',
  'taxable_amount',
  'additional_charges',
  'shipping_charges',
  'round_off',
  'grand_total',
  'advance_payment',
  'outstanding_balance',
  'potential_loss',
]);

const SYMBOL_TO_CURRENCY: Record<string, string> = {
  '£': 'GBP',
  '₹': 'INR',
  '€': 'EUR',
  '$': 'USD',
};

const MONTH_MAP: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

export interface InvoiceAnalysis {
  requestId: string;
  invoice: Record<string, unknown>;
  audit: Record<string, unknown> | null;
  processing: Record<string, unknown> | null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function parseInvoiceDate(rawDate: string): string | null {
  const trimmed = rawDate.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const d = new Date(`${trimmed}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().startsWith(trimmed)) {
      return trimmed;
    }
    return null;
  }
  const textMatch = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(trimmed);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const month = MONTH_MAP[textMatch[2].toLowerCase()];
    const year = Number(textMatch[3]);
    if (month && day >= 1 && day <= 31) {
      const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const d = new Date(`${iso}T00:00:00Z`);
      if (
        !Number.isNaN(d.getTime()) &&
        d.getUTCFullYear() === year &&
        d.getUTCMonth() + 1 === month &&
        d.getUTCDate() === day
      ) {
        return iso;
      }
    }
  }
  return null;
}

function moneyValue(v: unknown, currency: string): number | null {
  if (v == null) return null;
  let s: string;
  if (typeof v === 'number' && Number.isFinite(v)) {
    s = String(v);
  } else if (typeof v === 'string') {
    s = v.trim();
  } else {
    throw new Error('Invalid monetary value');
  }
  for (const [symbol, code] of Object.entries(SYMBOL_TO_CURRENCY)) {
    if (s.startsWith(symbol)) {
      if (currency !== code) {
        throw new Error('Currency symbol does not match invoice currency');
      }
      s = s.slice(symbol.length).trim();
      break;
    }
  }
  if (s.startsWith(`${currency} `)) {
    s = s.slice(currency.length).trim();
  }
  if (!FORMATTED_AMOUNT_RE.test(s)) {
    throw new Error('Invalid monetary value');
  }
  const parsed = Number(s.replaceAll(',', ''));
  if (!Number.isFinite(parsed)) {
    throw new Error('Invalid monetary value');
  }
  return parsed;
}

function coerceNumericAmounts(v: unknown, currency: string, depth: number): unknown {
  if (depth > 20) return v;
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if (AMOUNT_FIELDS.has(k) && val != null && typeof val === 'string') {
        out[k] = moneyValue(val, currency);
      } else {
        out[k] = coerceNumericAmounts(val, currency, depth + 1);
      }
    }
    return out;
  }
  if (Array.isArray(v)) {
    return v.map((item) => coerceNumericAmounts(item, currency, depth + 1));
  }
  return v;
}

export function normalizeEnvelope(
  body: unknown,
  requestId: string
): Record<string, unknown> {
  if (!isPlainObject(body)) {
    throw new Error('Invalid workflow response');
  }
  if (!requestId) {
    throw new Error('Missing request ID');
  }
  if (body.success === false) {
    throw new Error('Workflow reported failure');
  }
  if (body.request_id !== undefined && body.request_id !== requestId) {
    throw new Error('Workflow request ID mismatch');
  }

  const inv = body.invoice;
  if (!isPlainObject(inv)) {
    throw new Error('Missing invoice');
  }

  if ('supplier' in inv) {
    const currency = typeof inv.currency === 'string' && CURRENCY_RE.test(inv.currency)
      ? inv.currency
      : 'INR';
    const coercedInvoice = coerceNumericAmounts(inv, currency, 0) as Record<string, unknown>;
    const coercedAudit = isPlainObject(body.audit)
      ? (coerceNumericAmounts(body.audit, currency, 0) as Record<string, unknown>)
      : body.audit;
    return {
      ...body,
      success: true,
      request_id: requestId,
      invoice: coercedInvoice,
      audit: coercedAudit,
    };
  }

  const vendor = inv.vendor_name;
  if (typeof vendor !== 'string' || !vendor.trim()) {
    throw new Error('Missing vendor');
  }
  const currency = inv.currency;
  if (typeof currency !== 'string' || !CURRENCY_RE.test(currency)) {
    throw new Error('Invalid currency');
  }
  const rawDate = inv.invoice_date;
  if (typeof rawDate !== 'string') {
    throw new Error('Missing date');
  }
  const date = parseInvoiceDate(rawDate);
  if (!date) {
    throw new Error('Unsupported invoice date');
  }

  const descriptions = inv.individual_item_descriptions;
  if (!Array.isArray(descriptions) || descriptions.length > 2000) {
    throw new Error('Invalid item descriptions');
  }
  const prices = Array.isArray(inv.quantity_and_unit_prices)
    ? inv.quantity_and_unit_prices
    : [];
  if (prices.length > 2000) {
    throw new Error('Too many prices');
  }

  const items = descriptions.map((d, i) => {
    if (typeof d !== 'string' || d.length > 10000) {
      throw new Error('Invalid item description');
    }
    const item: Record<string, unknown> = {
      name: d,
      quantity: null,
      unit: null,
      unit_price: null,
      unit_price_incl_tax: null,
    };
    if (i < prices.length) {
      const p = prices[i];
      if (!isPlainObject(p)) {
        throw new Error('Invalid item price');
      }
      if (p.quantity != null) {
        const qtyNum = typeof p.quantity === 'string' ? Number(p.quantity) : p.quantity;
        if (typeof qtyNum !== 'number' || !Number.isFinite(qtyNum)) {
          throw new Error('Invalid quantity');
        }
        item.quantity = qtyNum;
      }
      item.unit_price = moneyValue(p.unit_price_excl_vat, currency);
      item.unit_price_incl_tax = moneyValue(p.unit_price_incl_vat, currency);
    }
    return item;
  });

  const subtotal = moneyValue(inv.subtotal, currency);
  const tax = moneyValue(inv.tax_amount, currency);
  const total = moneyValue(inv.total_payable_amount, currency);
  if (total == null) {
    throw new Error('Invalid total amount');
  }

  const findings: string[] = [];
  const auditFindings = isPlainObject(body.audit_findings)
    ? body.audit_findings
    : {};
  for (const key of [
    'duplicate_charges',
    'incorrect_calculations',
    'suspicious_amounts',
    'missing_information',
    'altered_or_inconsistent_details',
  ]) {
    if (auditFindings[key] === true) {
      findings.push(key.replaceAll('_', ' '));
    }
  }
  if (
    typeof auditFindings.notes === 'string' &&
    auditFindings.notes.length <= 10000 &&
    auditFindings.notes !== ''
  ) {
    findings.push(auditFindings.notes);
  }

  return {
    success: true,
    request_id: requestId,
    invoice: {
      invoice_number: inv.invoice_number,
      invoice_date: date,
      currency,
      invoice_type: null,
      supplier: { name: vendor },
      buyer: { name: inv.customer_name ?? null },
      items,
      financials: {
        subtotal,
        taxable_amount: null,
        tax_amount: tax,
        grand_total: total,
      },
      payment: { status: 'unknown' },
      missing_fields: [],
      requires_human_review: true,
    },
    audit: {
      status: 'review',
      findings,
      potential_loss: null,
      workflow_findings: auditFindings,
    },
    processing: body.processing ?? null,
  };
}

function validateTree(v: unknown, depth: number): void {
  if (depth > 20) {
    throw new Error('Invoice nesting exceeds limit');
  }
  if (isPlainObject(v)) {
    for (const [k, val] of Object.entries(v)) {
      if (k.startsWith('$') || k.includes('.')) {
        throw new Error('Invalid field name');
      }
      if (AMOUNT_FIELDS.has(k) && val != null) {
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          throw new Error(`${k} must be a number or null`);
        }
        continue;
      }
      validateTree(val, depth + 1);
    }
  } else if (Array.isArray(v)) {
    if (v.length > 2000) {
      throw new Error('Too many entries');
    }
    for (const item of v) {
      validateTree(item, depth + 1);
    }
  }
}

export function validateEnvelope(
  envelope: Record<string, unknown>,
  requestId: string
): InvoiceAnalysis {
  if (
    envelope.success !== true ||
    !requestId ||
    envelope.request_id !== requestId
  ) {
    throw new Error('Workflow failed or request ID mismatch');
  }
  const invoice = envelope.invoice;
  if (!isPlainObject(invoice)) {
    throw new Error('Invoice is required');
  }
  const number = invoice.invoice_number;
  if (typeof number !== 'string' || !number.trim() || number.length > 200) {
    throw new Error('Invoice number is required');
  }
  const supplier = invoice.supplier;
  if (!isPlainObject(supplier)) {
    throw new Error('Supplier is required');
  }
  const supplierName = supplier.name;
  if (
    typeof supplierName !== 'string' ||
    !supplierName.trim() ||
    supplierName.length > 300
  ) {
    throw new Error('Supplier name is required');
  }
  const date = invoice.invoice_date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !parseInvoiceDate(date)) {
    throw new Error('Invalid invoice date');
  }
  const currency = invoice.currency;
  if (typeof currency !== 'string' || !CURRENCY_RE.test(currency)) {
    throw new Error('Invalid currency');
  }
  const financials = invoice.financials;
  if (!isPlainObject(financials) || financials.grand_total == null) {
    throw new Error('Grand total is required');
  }
  if (typeof financials.grand_total !== 'number' || !Number.isFinite(financials.grand_total)) {
    throw new Error('Grand total must be numeric');
  }

  for (const key of ['_id', 'id', 'business_id', 'user_id']) {
    delete invoice[key];
  }
  validateTree(invoice, 0);

  const audit = isPlainObject(envelope.audit) ? envelope.audit : null;
  if (audit) {
    validateTree(audit, 0);
  }
  const processing = isPlainObject(envelope.processing) ? envelope.processing : null;

  return {
    requestId,
    invoice,
    audit,
    processing,
  };
}
