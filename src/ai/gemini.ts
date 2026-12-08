import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { InvoiceRecord } from '../demo/seed.js';
import type { SupportedDocumentMime } from '../validation/document.js';

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable Gemini AI photo extraction and AI Chat.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function mapGeminiError(err: unknown): Error {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Gemini AI request failed');
  const upper = rawMsg.toUpperCase();
  if (upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID') || upper.includes('403') || upper.includes('API KEY NOT VALID')) {
    return new Error(
      'Gemini API key was rejected. Please check or update GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return new Error(
      'Gemini API rate limit or quota reached. Please wait a moment and try again, or check your key quota in Settings > Secrets.'
    );
  }
  if (upper.includes('503') || upper.includes('UNAVAILABLE') || upper.includes('HIGH DEMAND') || upper.includes('OVERLOADED')) {
    return new Error(
      'Gemini AI service is temporarily busy due to high demand. Please retry in a few seconds.'
    );
  }
  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return new Error(
      `Gemini model "${PRIMARY_MODEL}" is currently unavailable for this endpoint. (${rawMsg})`
    );
  }
  return err instanceof Error ? err : new Error(rawMsg);
}

function isFailoverEligibleError(err: unknown): boolean {
  const upper = (err instanceof Error ? err.message : String(err)).toUpperCase();
  return (
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED') ||
    upper.includes('429') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('TIMEOUT')
  );
}

let primaryCooldownUntil = 0;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} TIMEOUT after ${ms}ms`)),
      ms
    );
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function withFastFallback(
  ai: GoogleGenAI,
  buildRequest: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0],
  primaryTimeoutMs = 5500
) {
  const tryFallback = async () => {
    try {
      return await withTimeout(
        ai.models.generateContent(buildRequest(FALLBACK_MODEL)),
        25000,
        FALLBACK_MODEL
      );
    } catch (fallbackErr) {
      if (isFailoverEligibleError(fallbackErr)) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        try {
          return await withTimeout(
            ai.models.generateContent(buildRequest(FALLBACK_MODEL)),
            25000,
            FALLBACK_MODEL
          );
        } catch (retryErr) {
          throw mapGeminiError(retryErr);
        }
      }
      throw mapGeminiError(fallbackErr);
    }
  };

  if (Date.now() < primaryCooldownUntil) {
    return tryFallback();
  }

  try {
    return await withTimeout(
      ai.models.generateContent(buildRequest(PRIMARY_MODEL)),
      primaryTimeoutMs,
      PRIMARY_MODEL
    );
  } catch (primaryErr) {
    if (!isFailoverEligibleError(primaryErr)) {
      throw mapGeminiError(primaryErr);
    }
    primaryCooldownUntil = Date.now() + 5 * 60 * 1000;
    return tryFallback();
  }
}

function parseJsonResponse<T>(text: string | undefined): T {
  const cleaned = (text || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error('Gemini returned an empty response');
  }
  return JSON.parse(cleaned) as T;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatAttachment {
  mimeType: SupportedDocumentMime;
  dataBase64: string;
  filename?: string;
}

export interface ChatResult {
  answer: string;
  suggested_questions: string[];
  sources: Array<{
    invoice_id: string;
    invoice_number: string;
    supplier_name: string;
  }>;
}

export async function chatWithInvoices(
  message: string,
  history: ChatTurn[],
  invoices: InvoiceRecord[],
  attachment?: ChatAttachment
): Promise<ChatResult> {
  const ai = getClient();

  const compactInvoices = invoices.map((inv) => ({
    id: inv.id,
    invoice_number: inv.invoice_number,
    invoice_date: inv.invoice_date,
    currency: inv.currency,
    source: inv.source,
    supplier: inv.supplier?.name,
    payment_status: inv.payment?.status,
    grand_total: inv.financials?.grand_total,
    taxable_amount: inv.financials?.taxable_amount,
    cgst: inv.financials?.cgst ?? null,
    sgst: inv.financials?.sgst ?? null,
    igst: inv.financials?.igst ?? null,
    tax_amount: inv.financials?.tax_amount ?? null,
    audit_status: inv.audit?.status,
    audit_findings: (inv.audit?.findings || []).filter(Boolean),
    potential_loss: inv.audit?.potential_loss ?? 0,
    items: (inv.items || []).map((item) => ({
      name: item.name,
      qty: item.quantity,
      unit: item.unit,
      unit_price: item.unit_price,
      total: item.total ?? null,
    })),
  }));

  const systemInstruction = [
    'You are AuditGuard AI, a precise financial audit and procurement assistant.',
    'Answer strictly using the provided workspace invoice dataset and any attached document/photo in this message. Do not invent invoices, totals, GST figures, or suppliers.',
    'If the user attached an invoice photo or PDF, inspect every visible line item, tax value, supplier detail, and total carefully, compare against existing workspace records when relevant (e.g. duplicate invoice numbers or price differences), and highlight any discrepancies.',
    'Keep answers concise, factual, and well-structured with exact invoice numbers and formatted currency amounts.',
    'Remind users when appropriate that flagged audit items are prompts for human review, not proof of fraud.',
    'Whenever you cite specific existing workspace invoices, include their matching id, invoice_number, and supplier_name in sources.',
    'Provide 2-3 relevant follow-up questions in suggested_questions.',
    `Current workspace invoice dataset (${compactInvoices.length} records):\n${JSON.stringify(compactInvoices)}`,
  ].join('\n\n');

  const conversationText = history
    .slice(-8)
    .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content}`)
    .join('\n');

  const prompt = conversationText
    ? `Recent conversation:\n${conversationText}\n\nUser: ${message}`
    : message;

  const contents = attachment
    ? {
        parts: [
          {
            inlineData: {
              mimeType: attachment.mimeType,
              data: attachment.dataBase64,
            },
          },
          {
            text: attachment.filename
              ? `[Attached file: ${attachment.filename}]\n${prompt}`
              : prompt,
          },
        ],
      }
    : prompt;

  const response = await withFastFallback(ai, (model) => ({
    model,
    contents,
    config: {
      ...(model === PRIMARY_MODEL
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: {
            type: Type.STRING,
            description: 'Clear, accurate plain-text or lightly formatted response.',
          },
          suggested_questions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2 to 3 concise follow-up questions grounded in the workspace invoices.',
          },
          sources: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                invoice_id: { type: Type.STRING },
                invoice_number: { type: Type.STRING },
                supplier_name: { type: Type.STRING },
              },
              required: ['invoice_id', 'invoice_number', 'supplier_name'],
            },
          },
        },
        required: ['answer', 'suggested_questions', 'sources'],
      },
    },
  }));

  const parsed = parseJsonResponse<ChatResult>(response.text);
  return {
    answer: parsed.answer || 'No answer generated.',
    suggested_questions: Array.isArray(parsed.suggested_questions)
      ? parsed.suggested_questions.slice(0, 4)
      : [],
    sources: Array.isArray(parsed.sources) ? parsed.sources.slice(0, 8) : [],
  };
}

function toFiniteNumberOrNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.replaceAll(',', '').trim());
    if (v.trim() !== '' && Number.isFinite(n)) return n;
  }
  return null;
}

export async function extractInvoiceWithGemini(
  filename: string,
  buffer: Buffer,
  mime: SupportedDocumentMime,
  requestId: string
): Promise<Record<string, unknown>> {
  const ai = getClient();

  const prompt = `Extract structured invoice data and perform a careful financial consistency audit on this uploaded invoice photo/document (${filename}).
Return exact numbers where visible (do not guess missing tax components; use null if unknown).
Convert invoice_date to strict YYYY-MM-DD format (if unreadable or missing, use today's date in YYYY-MM-DD).
Use ISO 4217 3-letter currency code (e.g. INR, USD, EUR, GBP; default INR if symbol is ₹ or unspecified).
Extract every visible line item with name, quantity, unit, unit_price, and total.
Check if line item totals match subtotal + taxes - discount = grand_total; if discrepancies exist, set audit_status to "warning" or "critical" and explain clearly in audit_findings.`;

  const response = await withFastFallback(ai, (model) => ({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mime,
            data: buffer.toString('base64'),
          },
        },
        { text: prompt },
      ],
    },
    config: {
      ...(model === PRIMARY_MODEL
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
      systemInstruction:
        'You extract structured commercial invoice and receipt records from photos and PDFs for human purchasing and audit review. Never fabricate unreadable line items.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          invoice_number: { type: Type.STRING },
          invoice_date: { type: Type.STRING },
          due_date: { type: Type.STRING, nullable: true },
          currency: { type: Type.STRING },
          supplier_name: { type: Type.STRING },
          supplier_gstin: { type: Type.STRING, nullable: true },
          buyer_name: { type: Type.STRING, nullable: true },
          payment_status: { type: Type.STRING },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                quantity: { type: Type.NUMBER, nullable: true },
                unit: { type: Type.STRING, nullable: true },
                unit_price: { type: Type.NUMBER, nullable: true },
                unit_price_incl_tax: { type: Type.NUMBER, nullable: true },
                total: { type: Type.NUMBER, nullable: true },
              },
              required: ['name'],
            },
          },
          subtotal: { type: Type.NUMBER, nullable: true },
          discount: { type: Type.NUMBER, nullable: true },
          taxable_amount: { type: Type.NUMBER, nullable: true },
          tax_amount: { type: Type.NUMBER, nullable: true },
          cgst: { type: Type.NUMBER, nullable: true },
          sgst: { type: Type.NUMBER, nullable: true },
          igst: { type: Type.NUMBER, nullable: true },
          grand_total: { type: Type.NUMBER },
          audit_status: { type: Type.STRING },
          audit_findings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          potential_loss: { type: Type.NUMBER, nullable: true },
          missing_fields: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'invoice_number',
          'invoice_date',
          'currency',
          'supplier_name',
          'grand_total',
          'audit_status',
        ],
      },
    },
  }), 10000);

  const data = parseJsonResponse<Record<string, unknown>>(response.text);

  const allowedAudit = new Set(['verified', 'warning', 'critical', 'review']);
  const rawStatus =
    typeof data.audit_status === 'string' ? data.audit_status.toLowerCase() : 'review';
  const auditStatus = allowedAudit.has(rawStatus) ? rawStatus : 'review';

  const rawPay =
    typeof data.payment_status === 'string' ? data.payment_status.toLowerCase() : 'unknown';
  const paymentStatus = ['paid', 'pending', 'unknown'].includes(rawPay)
    ? rawPay
    : 'unknown';

  const rawDate = typeof data.invoice_date === 'string' ? data.invoice_date.trim() : '';
  const validIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate
    : new Date().toISOString().slice(0, 10);

  const rawCurrency =
    typeof data.currency === 'string' && /^[A-Z]{3}$/.test(data.currency.trim())
      ? data.currency.trim()
      : 'INR';

  const cleanItems = Array.isArray(data.items)
    ? data.items.map((raw) => {
        const it = (raw || {}) as Record<string, unknown>;
        return {
          name: String(it.name || 'Line item'),
          quantity: toFiniteNumberOrNull(it.quantity),
          unit: typeof it.unit === 'string' ? it.unit : null,
          unit_price: toFiniteNumberOrNull(it.unit_price),
          unit_price_incl_tax: toFiniteNumberOrNull(it.unit_price_incl_tax),
          total: toFiniteNumberOrNull(it.total),
        };
      })
    : [];

  return {
    success: true,
    request_id: requestId,
    invoice: {
      invoice_number: String(
        data.invoice_number || `GEMINI-${requestId.slice(0, 6).toUpperCase()}`
      ),
      invoice_date: validIsoDate,
      due_date: typeof data.due_date === 'string' ? data.due_date : undefined,
      currency: rawCurrency,
      invoice_type: 'purchase',
      supplier: {
        name: String(data.supplier_name || 'Unknown Supplier'),
        gstin: typeof data.supplier_gstin === 'string' ? data.supplier_gstin : null,
      },
      buyer: {
        name: typeof data.buyer_name === 'string' ? data.buyer_name : null,
      },
      items: cleanItems,
      financials: {
        subtotal: toFiniteNumberOrNull(data.subtotal),
        discount: toFiniteNumberOrNull(data.discount),
        taxable_amount: toFiniteNumberOrNull(data.taxable_amount),
        tax_amount: toFiniteNumberOrNull(data.tax_amount),
        cgst: toFiniteNumberOrNull(data.cgst),
        sgst: toFiniteNumberOrNull(data.sgst),
        igst: toFiniteNumberOrNull(data.igst),
        grand_total: toFiniteNumberOrNull(data.grand_total) ?? 0,
      },
      payment: { status: paymentStatus },
      missing_fields: Array.isArray(data.missing_fields) ? data.missing_fields : [],
      requires_human_review: true,
    },
    audit: {
      status: auditStatus,
      findings: Array.isArray(data.audit_findings) ? data.audit_findings : [],
      potential_loss: toFiniteNumberOrNull(data.potential_loss) ?? 0,
    },
    processing: {
      provider: 'gemini',
      model: PRIMARY_MODEL,
    },
  };
}

export async function analyseSuppliersWithGemini(
  invoices: InvoiceRecord[],
  product?: string
): Promise<string> {
  if (invoices.length === 0) {
    return 'Your live workspace has no invoices yet. Upload an invoice photo/PDF or add a manual invoice to generate supplier insights.';
  }
  const ai = getClient();
  const bySupplier = new Map<
    string,
    {
      supplier: string;
      currency: string;
      count: number;
      total: number;
      flagged: number;
      items: string[];
    }
  >();

  for (const inv of invoices) {
    const name = inv.supplier?.name || 'Unknown';
    const cur = inv.currency || 'INR';
    const key = `${name}|${cur}`;
    const entry = bySupplier.get(key) || {
      supplier: name,
      currency: cur,
      count: 0,
      total: 0,
      flagged: 0,
      items: [],
    };
    entry.count += 1;
    entry.total += Number(inv.financials?.grand_total || 0);
    if (inv.audit?.status !== 'verified') entry.flagged += 1;
    for (const item of inv.items || []) {
      if (item.name && entry.items.length < 8) {
        entry.items.push(
          item.unit_price != null ? `${item.name} (${item.unit_price})` : item.name
        );
      }
    }
    bySupplier.set(key, entry);
  }

  const aggregated = Array.from(bySupplier.values()).sort((a, b) => b.total - a.total);
  const focusNote = product ? ` Focus especially on item/category "${product}".` : '';

  const response = await withFastFallback(ai, (model) => ({
    model,
    contents: `Analyze supplier spend distribution, unit price consistency, and concentration risk from these aggregated invoice metrics.${focusNote}\n${JSON.stringify(aggregated)}`,
    config: {
      ...(model === PRIMARY_MODEL
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
      systemInstruction:
        'Provide a crisp, objective procurement analysis in 4-5 short bullet points. Note clearly that unit-price comparisons require matching specifications, units, and tax treatment.',
    },
  }));

  return (response.text || '').trim() || 'No supplier analysis returned.';
}

