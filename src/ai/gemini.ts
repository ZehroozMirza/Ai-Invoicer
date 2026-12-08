import { GoogleGenAI, Type } from '@google/genai';
import type { InvoiceRecord } from '../demo/seed.js';
import type { SupportedDocumentMime } from '../validation/document.js';

const MODEL = 'gemini-4-hydrogen';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to use built-in Gemini AI.'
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

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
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
  invoices: InvoiceRecord[]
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
    'Answer strictly using the provided workspace invoice dataset. Do not invent invoices, totals, GST figures, or suppliers.',
    'Keep answers concise, factual, and well-structured with exact invoice numbers and formatted currency amounts.',
    'Remind users when appropriate that flagged audit items are prompts for human review, not proof of fraud.',
    'Whenever you cite specific invoices, include their matching id, invoice_number, and supplier_name in sources.',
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

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: {
            type: Type.STRING,
            description: 'Clear, accurate markdown-free or lightly formatted plain-text response.',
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
  });

  const raw = (response.text || '').trim();
  if (!raw) {
    throw new Error('Gemini returned an empty response');
  }
  const parsed = JSON.parse(raw) as ChatResult;
  return {
    answer: parsed.answer || 'No answer generated.',
    suggested_questions: Array.isArray(parsed.suggested_questions)
      ? parsed.suggested_questions.slice(0, 4)
      : [],
    sources: Array.isArray(parsed.sources) ? parsed.sources.slice(0, 8) : [],
  };
}

export async function extractInvoiceWithGemini(
  filename: string,
  buffer: Buffer,
  mime: SupportedDocumentMime,
  requestId: string
): Promise<Record<string, unknown>> {
  const ai = getClient();

  const prompt = `Extract structured invoice data and perform a careful financial consistency audit on this uploaded document (${filename}).
Return exact numbers where visible (do not guess missing tax components; use null if unknown).
Convert invoice_date to strict YYYY-MM-DD format (if missing, use today's date in YYYY-MM-DD).
Use ISO 4217 3-letter currency code (e.g. INR, USD, EUR, GBP; default INR if symbol is ₹ or unspecified).
Check if line item totals match subtotal + taxes = grand_total; if discrepancies exist, set audit.status to "warning" or "critical" and explain clearly in audit.findings.`;

  const response = await ai.models.generateContent({
    model: MODEL,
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
      systemInstruction:
        'You extract structured commercial invoice records for human purchasing and audit review. Never fabricate unreadable line items.',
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
  });

  const raw = (response.text || '').trim();
  if (!raw) {
    throw new Error('Gemini returned an empty extraction response');
  }
  const data = JSON.parse(raw) as Record<string, unknown>;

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

  return {
    success: true,
    request_id: requestId,
    invoice: {
      invoice_number: String(data.invoice_number || `GEMINI-${requestId.slice(0, 6).toUpperCase()}`),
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
      items: Array.isArray(data.items) ? data.items : [],
      financials: {
        subtotal: typeof data.subtotal === 'number' ? data.subtotal : null,
        discount: typeof data.discount === 'number' ? data.discount : null,
        taxable_amount: typeof data.taxable_amount === 'number' ? data.taxable_amount : null,
        tax_amount: typeof data.tax_amount === 'number' ? data.tax_amount : null,
        cgst: typeof data.cgst === 'number' ? data.cgst : null,
        sgst: typeof data.sgst === 'number' ? data.sgst : null,
        igst: typeof data.igst === 'number' ? data.igst : null,
        grand_total: Number(data.grand_total || 0),
      },
      payment: { status: paymentStatus },
      missing_fields: Array.isArray(data.missing_fields) ? data.missing_fields : [],
      requires_human_review: true,
    },
    audit: {
      status: auditStatus,
      findings: Array.isArray(data.audit_findings) ? data.audit_findings : [],
      potential_loss: typeof data.potential_loss === 'number' ? data.potential_loss : 0,
    },
    processing: {
      provider: 'gemini',
      model: MODEL,
    },
  };
}

export async function analyseSuppliersWithGemini(
  invoices: InvoiceRecord[]
): Promise<string> {
  const ai = getClient();
  const summary = invoices.map((inv) => ({
    supplier: inv.supplier?.name,
    date: inv.invoice_date,
    currency: inv.currency,
    grand_total: inv.financials?.grand_total,
    audit_status: inv.audit?.status,
    items: (inv.items || []).map((i) => ({
      name: i.name,
      unit: i.unit,
      qty: i.quantity,
      unit_price: i.unit_price,
    })),
  }));

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: `Analyze supplier spend distribution, unit price consistency, and concentration risk from these invoice records:\n${JSON.stringify(summary)}`,
    config: {
      systemInstruction:
        'Provide a concise, objective procurement analysis in 4-6 bullet points. Note clearly that price comparisons require matching specifications, units, and tax treatment.',
    },
  });

  return (response.text || '').trim() || 'No supplier analysis returned.';
}
