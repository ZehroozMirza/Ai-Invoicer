import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  analyseSuppliersWithGemini,
  chatWithInvoices,
  extractInvoiceWithGemini,
  isGeminiConfigured,
  type ChatTurn,
} from './src/ai/gemini.js';
import { generateDemoReport } from './src/demo/report.js';
import { seedDemoInvoices, type InvoiceRecord } from './src/demo/seed.js';
import {
  inspectN8nWorkflows,
  postInvoiceToN8n,
  postJsonToN8n,
  testN8nConnectivity,
} from './src/integrations/n8n.js';
import { normalizeEnvelope, validateEnvelope } from './src/invoices/normalize.js';
import { validateDocument } from './src/validation/document.js';

function env(key: string, fallback: string): string {
  const value = process.env[key];
  return value && value !== '' ? value : fallback;
}

function generateId(): string {
  return crypto.randomBytes(16).toString('hex');
}

const allowHttp = env('APP_ENV', 'development') === 'development';
const demoMode = process.env.DEMO_MODE
  ? process.env.DEMO_MODE.toLowerCase() === 'true'
  : !process.env.MONGODB_URI;

const workspaceInvoices: InvoiceRecord[] = seedDemoInvoices();
const fileHashMap = new Map<string, string>();
const emailSyncHistory: Array<{
  id: string;
  timestamp: string;
  status: 'success' | 'error';
  imported: number;
  message: string;
}> = [];

const maxUploadMbRaw = Number.parseInt(env('MAX_UPLOAD_MB', '20'), 10);
const maxUploadMb =
  Number.isFinite(maxUploadMbRaw) && maxUploadMbRaw >= 1 && maxUploadMbRaw <= 100
    ? maxUploadMbRaw
    : 20;

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxUploadMb * 1024 * 1024,
    files: 25,
  },
}).fields([
  { name: 'file', maxCount: 25 },
  { name: 'files', maxCount: 25 },
]);

function toInvoiceRecord(
  id: string,
  analysis: ReturnType<typeof validateEnvelope>,
  source: string
): InvoiceRecord {
  const inv = analysis.invoice;
  const supplier = (inv.supplier || {}) as Record<string, unknown>;
  const buyer = (inv.buyer || {}) as Record<string, unknown>;
  const financials = (inv.financials || {}) as Record<string, unknown>;
  const payment = (inv.payment || {}) as Record<string, unknown>;
  const audit = (analysis.audit || {}) as Record<string, unknown>;

  return {
    id,
    invoice_number: String(inv.invoice_number),
    invoice_date: String(inv.invoice_date),
    due_date: typeof inv.due_date === 'string' ? inv.due_date : undefined,
    currency: String(inv.currency || 'INR'),
    invoice_type: typeof inv.invoice_type === 'string' ? inv.invoice_type : 'purchase',
    source,
    supplier: {
      name: String(supplier.name || 'Unknown Supplier'),
      gstin: typeof supplier.gstin === 'string' ? supplier.gstin : null,
    },
    buyer: {
      name: typeof buyer.name === 'string' ? buyer.name : null,
    },
    items: Array.isArray(inv.items)
      ? inv.items.map((item) => {
          const it = (item || {}) as Record<string, unknown>;
          return {
            name: String(it.name || 'Line item'),
            quantity: typeof it.quantity === 'number' ? it.quantity : null,
            unit: typeof it.unit === 'string' ? it.unit : null,
            unit_price: typeof it.unit_price === 'number' ? it.unit_price : null,
            unit_price_incl_tax:
              typeof it.unit_price_incl_tax === 'number' ? it.unit_price_incl_tax : null,
            taxable_value: typeof it.taxable_value === 'number' ? it.taxable_value : null,
            tax_rate: typeof it.tax_rate === 'number' ? it.tax_rate : null,
            total: typeof it.total === 'number' ? it.total : null,
          };
        })
      : [],
    financials: {
      subtotal: typeof financials.subtotal === 'number' ? financials.subtotal : null,
      discount: typeof financials.discount === 'number' ? financials.discount : null,
      taxable_amount:
        typeof financials.taxable_amount === 'number' ? financials.taxable_amount : null,
      tax_amount: typeof financials.tax_amount === 'number' ? financials.tax_amount : null,
      cgst: typeof financials.cgst === 'number' ? financials.cgst : null,
      sgst: typeof financials.sgst === 'number' ? financials.sgst : null,
      igst: typeof financials.igst === 'number' ? financials.igst : null,
      grand_total: Number(financials.grand_total || 0),
    },
    payment: {
      status: typeof payment.status === 'string' ? payment.status : 'unknown',
    },
    audit: {
      status: typeof audit.status === 'string' ? audit.status : 'review',
      findings: Array.isArray(audit.findings)
        ? audit.findings.map((f) => String(f)).filter(Boolean)
        : [],
      potential_loss:
        typeof audit.potential_loss === 'number' ? audit.potential_loss : 0,
    },
    missing_fields: Array.isArray(inv.missing_fields)
      ? inv.missing_fields.map((m) => String(m))
      : [],
    synthetic: false,
  };
}

function enrichAuditChecks(record: InvoiceRecord): InvoiceRecord {
  const findings = [...(record.audit?.findings || []).filter(Boolean)];
  let status = record.audit?.status || 'verified';
  let potentialLoss = Number(record.audit?.potential_loss || 0);

  // Check duplicate invoice_number for the same supplier
  const duplicate = workspaceInvoices.find(
    (inv) =>
      inv.id !== record.id &&
      inv.invoice_number.trim().toLowerCase() === record.invoice_number.trim().toLowerCase() &&
      inv.supplier?.name?.trim().toLowerCase() === record.supplier?.name?.trim().toLowerCase()
  );
  if (duplicate) {
    const dupMsg = `Duplicate invoice number (${record.invoice_number}) already exists for ${record.supplier?.name}.`;
    if (!findings.some((f) => f.includes('Duplicate invoice number'))) {
      findings.push(dupMsg);
    }
    if (status === 'verified' || status === 'review') {
      status = 'warning';
    }
    if (potentialLoss === 0) {
      potentialLoss = Number(record.financials?.grand_total || 0);
    }
  }

  // Check basic subtotal + tax vs grand_total arithmetic when both are present
  const sub = record.financials?.subtotal;
  const grand = record.financials?.grand_total;
  const gstSum =
    Number(record.financials?.cgst || 0) +
    Number(record.financials?.sgst || 0) +
    Number(record.financials?.igst || 0);
  const tax =
    record.financials?.tax_amount != null
      ? Number(record.financials.tax_amount)
      : gstSum;

  if (typeof sub === 'number' && Number.isFinite(sub) && Number.isFinite(grand)) {
    const discount = Number(record.financials?.discount || 0);
    const expected = sub - discount + tax;
    const diff = Math.abs(expected - grand);
    if (diff > 2 && expected > 0) {
      const mathMsg = `Recorded grand total (${grand.toFixed(2)}) differs from subtotal + tax - discount (${expected.toFixed(2)}) by ${diff.toFixed(2)}.`;
      if (!findings.some((f) => f.includes('Recorded grand total'))) {
        findings.push(mathMsg);
      }
      status = 'critical';
      potentialLoss = Math.max(potentialLoss, Number(diff.toFixed(2)));
    }
  }

  return {
    ...record,
    audit: {
      status,
      findings,
      potential_loss: potentialLoss,
    },
  };
}

const app = express();

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

app.use(express.json({ limit: '256kb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  const n8nInfo = inspectN8nWorkflows(allowHttp);
  const configuredCount = n8nInfo.workflows.filter((w) => w.configured && w.validUrl).length;
  const geminiReady = isGeminiConfigured();

  res.json({
    backend: 'ok',
    database: demoMode ? 'in-memory workspace' : 'connected',
    n8n: configuredCount > 0 ? `${configuredCount} workflow(s) configured` : 'not configured',
    ai: geminiReady ? 'gemini-4-hydrogen ready' : 'unconfigured',
    gemini_configured: geminiReady,
    mode: demoMode ? 'demo' : 'live',
    n8n_invoice_configured: Boolean((process.env.N8N_INVOICE_ANALYSIS_WEBHOOK || '').trim()),
    n8n_chat_configured: Boolean((process.env.N8N_CHAT_WEBHOOK || '').trim()),
    n8n_email_configured: Boolean((process.env.N8N_EMAIL_FETCH_WEBHOOK || '').trim()),
    max_upload_mb: maxUploadMb,
  });
});

app.get('/api/n8n/status', (_req: Request, res: Response) => {
  res.json(inspectN8nWorkflows(allowHttp));
});

app.post('/api/n8n/test', async (_req: Request, res: Response) => {
  const result = await testN8nConnectivity(allowHttp);
  res.json(result);
});

app.get('/api/invoices', (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const source = typeof req.query.source === 'string' ? req.query.source.trim() : '';
  const auditStatus = typeof req.query.audit === 'string' ? req.query.audit.trim() : '';

  const filtered = workspaceInvoices.filter((inv) => {
    if (search) {
      const hay = `${inv.invoice_number} ${inv.supplier?.name || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (source && inv.source !== source) return false;
    if (auditStatus && inv.audit?.status !== auditStatus) return false;
    return true;
  });

  res.json({ invoices: filtered });
});

app.get('/api/invoices/:id', (req: Request, res: Response) => {
  const found = workspaceInvoices.find((inv) => inv.id === req.params.id);
  if (!found) {
    res.status(404).json({ error: 'Invoice not found' });
    return;
  }
  res.json(found);
});

app.patch('/api/invoices/:id', (req: Request, res: Response) => {
  const found = workspaceInvoices.find((inv) => inv.id === req.params.id);
  if (!found) {
    res.status(404).json({ error: 'Invoice not found' });
    return;
  }
  const { payment_status, audit_status, finding_note } = req.body || {};

  if (typeof payment_status === 'string') {
    if (!['paid', 'pending', 'unknown'].includes(payment_status)) {
      res.status(400).json({ error: 'Invalid payment status' });
      return;
    }
    found.payment = { ...found.payment, status: payment_status };
  }

  if (typeof audit_status === 'string') {
    if (!['verified', 'warning', 'critical', 'review'].includes(audit_status)) {
      res.status(400).json({ error: 'Invalid audit status' });
      return;
    }
    found.audit = { ...found.audit, status: audit_status };
  }

  if (typeof finding_note === 'string' && finding_note.trim()) {
    const existing = Array.isArray(found.audit?.findings)
      ? found.audit.findings.filter(Boolean)
      : [];
    found.audit = {
      ...found.audit,
      findings: [...existing, finding_note.trim()],
    };
  }

  res.json(found);
});

app.delete('/api/invoices/:id', (req: Request, res: Response) => {
  const idx = workspaceInvoices.findIndex((inv) => inv.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Invoice not found' });
    return;
  }
  const removed = workspaceInvoices.splice(idx, 1)[0];
  for (const [hash, id] of fileHashMap.entries()) {
    if (id === removed.id) {
      fileHashMap.delete(hash);
    }
  }
  res.json({ success: true });
});

app.get('/api/dashboard', (_req: Request, res: Response) => {
  const byCurrency = new Map<
    string,
    {
      currency: string;
      count: number;
      total: number;
      tax: number;
      gst: number;
      flagged: number;
      potential_loss: number;
    }
  >();

  for (const inv of workspaceInvoices) {
    const cur = inv.currency || 'INR';
    const entry = byCurrency.get(cur) || {
      currency: cur,
      count: 0,
      total: 0,
      tax: 0,
      gst: 0,
      flagged: 0,
      potential_loss: 0,
    };
    const gst =
      Number(inv.financials?.cgst || 0) +
      Number(inv.financials?.sgst || 0) +
      Number(inv.financials?.igst || 0);
    const hasGst =
      inv.financials?.cgst != null ||
      inv.financials?.sgst != null ||
      inv.financials?.igst != null;
    const tax = hasGst ? gst : Number(inv.financials?.tax_amount || 0);

    entry.count += 1;
    entry.total += Number(inv.financials?.grand_total || 0);
    entry.gst += gst;
    entry.tax += tax;
    if (inv.audit?.status !== 'verified') {
      entry.flagged += 1;
      entry.potential_loss += Number(inv.audit?.potential_loss || 0);
    }
    byCurrency.set(cur, entry);
  }

  res.json({
    currencies: Array.from(byCurrency.values()),
    invoice_count: workspaceInvoices.length,
  });
});

async function handleInvoiceUpload(req: Request, res: Response): Promise<void> {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  const uploadedFiles = [...(filesMap?.file || []), ...(filesMap?.files || [])];

  if (uploadedFiles.length === 0) {
    res.status(400).json({ error: 'Select a PDF, JPEG, PNG or WebP image' });
    return;
  }

  const requestedEngine =
    typeof req.body?.engine === 'string' ? req.body.engine : 'auto';
  const n8nInvoiceUrl = (process.env.N8N_INVOICE_ANALYSIS_WEBHOOK || '').trim();
  const n8nBulkUrl = (process.env.N8N_BULK_ANALYSIS_WEBHOOK || '').trim();
  const timeoutSecRaw = Number.parseInt(env('N8N_TIMEOUT_SECONDS', '300'), 10);
  const timeoutSec =
    Number.isFinite(timeoutSecRaw) && timeoutSecRaw >= 1 && timeoutSecRaw <= 900
      ? timeoutSecRaw
      : 300;
  const workspaceId = env('WORKSPACE_ID', 'owner');
  const workspaceUser = env('WORKSPACE_USER', 'workspace-owner');

  const results: Array<Record<string, unknown>> = [];

  for (const file of uploadedFiles) {
    const result: Record<string, unknown> = {
      name: file.originalname,
      status: 'failed',
    };

    try {
      const mime = validateDocument(file.buffer);
      const digest = crypto.createHash('sha256').update(file.buffer).digest('hex');

      const existingId = fileHashMap.get(digest);
      if (existingId && workspaceInvoices.some((inv) => inv.id === existingId)) {
        result.status = 'existing';
        result.invoice_id = existingId;
        result.message = 'Identical document already imported in workspace';
        results.push(result);
        continue;
      }

      const targetWebhook =
        uploadedFiles.length > 1 && n8nBulkUrl ? n8nBulkUrl : n8nInvoiceUrl;

      const useN8n =
        requestedEngine === 'n8n' ||
        (requestedEngine === 'auto' && Boolean(targetWebhook));

      const requestId = generateId();
      let rawEnvelope: unknown;
      let engineUsed: 'n8n' | 'gemini';

      if (useN8n) {
        if (!targetWebhook) {
          result.error =
            'N8N_INVOICE_ANALYSIS_WEBHOOK is not configured. Switch extraction mode to Gemini AI or configure n8n.';
          results.push(result);
          continue;
        }
        rawEnvelope = await postInvoiceToN8n(
          {
            timeoutMs: timeoutSec * 1000,
            secret: process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
            apiKey: process.env.N8N_API_KEY || '',
            baseUrl: process.env.N8N_BASE_URL || '',
            invoiceWebhookUrl: targetWebhook,
            allowHttp,
          },
          file.originalname,
          file.buffer,
          mime,
          {
            request_id: requestId,
            user_id: workspaceUser,
            business_id: workspaceId,
            source: uploadedFiles.length > 1 ? 'bulk' : 'manual',
            ticket_id: requestId,
            title: 'Invoice Image Analysis',
            description: 'Extract invoice information for human review.',
          }
        );
        engineUsed = 'n8n';
      } else {
        rawEnvelope = await extractInvoiceWithGemini(
          file.originalname,
          file.buffer,
          mime,
          requestId
        );
        engineUsed = 'gemini';
      }

      // Support batch array responses from bulk n8n webhooks as well as single envelope responses
      const envelopeObj = rawEnvelope as Record<string, unknown> | null;
      if (
        envelopeObj &&
        Array.isArray(envelopeObj.invoices) &&
        !envelopeObj.invoice &&
        envelopeObj.invoices.length > 0
      ) {
        const first = envelopeObj.invoices[0] as Record<string, unknown>;
        rawEnvelope =
          first && 'invoice' in first
            ? { success: true, request_id: requestId, ...first }
            : { success: true, request_id: requestId, invoice: first };
      }

      const normalized = normalizeEnvelope(rawEnvelope, requestId);
      const analysis = validateEnvelope(normalized, requestId);

      const newId = `inv-${generateId().slice(0, 10)}`;
      const record = enrichAuditChecks(
        toInvoiceRecord(
          newId,
          analysis,
          uploadedFiles.length > 1 ? 'bulk' : 'manual'
        )
      );
      workspaceInvoices.unshift(record);
      fileHashMap.set(digest, newId);

      result.status = 'saved';
      result.engine = engineUsed;
      result.invoice_id = newId;
      result.message =
        engineUsed === 'n8n'
          ? 'Analysed via n8n workflow and saved to inbox'
          : 'Analysed via Gemini AI and saved to inbox';
      result.invoice = record;
    } catch (err) {
      result.error = err instanceof Error ? err.message : 'Upload processing failed';
    }

    results.push(result);
  }

  res.json({ results, demo: demoMode });
}

const uploadRoute = (req: Request, res: Response) => {
  uploadMiddleware(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: 'Invalid upload or file exceeds size limit' });
      return;
    }
    void handleInvoiceUpload(req, res);
  });
};

app.post('/api/invoices/upload', uploadRoute);
app.post('/api/invoices/bulk-upload', uploadRoute);

app.get('/api/email-history', (_req: Request, res: Response) => {
  res.json({ history: emailSyncHistory });
});

app.post('/api/invoices/sync-email', async (req: Request, res: Response) => {
  const emailWebhook = (process.env.N8N_EMAIL_FETCH_WEBHOOK || '').trim();
  if (!emailWebhook) {
    res.status(503).json({
      error:
        'N8N_EMAIL_FETCH_WEBHOOK is not configured. Configure the n8n Gmail fetch webhook in environment settings to sync emails.',
    });
    return;
  }

  const requestId = generateId();
  const maxEmails = Number(req.body?.max_emails || 20);
  const dateFrom = req.body?.date_from || null;
  const dateTo = req.body?.date_to || null;

  try {
    const raw = (await postJsonToN8n(
      emailWebhook,
      process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
      {
        request_id: requestId,
        user_id: env('WORKSPACE_USER', 'workspace-owner'),
        business_id: env('WORKSPACE_ID', 'owner'),
        source: 'gmail',
        max_emails: Number.isFinite(maxEmails) ? maxEmails : 20,
        unread_only: Boolean(req.body?.unread_only),
        date_from: dateFrom,
        date_to: dateTo,
      },
      allowHttp
    )) as Record<string, unknown>;

    const items = Array.isArray(raw?.invoices) ? raw.invoices : [];
    let imported = 0;

    for (const item of items) {
      try {
        const candidate =
          item && typeof item === 'object' && 'invoice' in item
            ? { success: true, request_id: requestId, ...(item as Record<string, unknown>) }
            : { success: true, request_id: requestId, invoice: item };
        const normalized = normalizeEnvelope(candidate, requestId);
        const analysis = validateEnvelope(normalized, requestId);
        const newId = `gmail-${generateId().slice(0, 8)}`;
        workspaceInvoices.unshift(
          enrichAuditChecks(toInvoiceRecord(newId, analysis, 'gmail'))
        );
        imported++;
      } catch {
        // Skip invalid individual email attachment
      }
    }

    const entry = {
      id: requestId,
      timestamp: new Date().toISOString(),
      status: 'success' as const,
      imported,
      message: `Synced ${imported} invoice(s) from n8n email workflow`,
    };
    emailSyncHistory.unshift(entry);
    res.json({ success: true, imported, entry });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Email sync failed';
    emailSyncHistory.unshift({
      id: requestId,
      timestamp: new Date().toISOString(),
      status: 'error',
      imported: 0,
      message: msg,
    });
    res.status(502).json({ error: msg });
  }
});

app.post('/api/chat', async (req: Request, res: Response) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) {
    res.status(400).json({ error: 'Message is required' });
    return;
  }

  const history = Array.isArray(req.body?.history)
    ? (req.body.history as ChatTurn[]).filter(
        (t) =>
          (t.role === 'user' || t.role === 'assistant') &&
          typeof t.content === 'string'
      )
    : [];

  const requestedEngine =
    typeof req.body?.engine === 'string' ? req.body.engine : 'auto';
  const n8nChatUrl = (process.env.N8N_CHAT_WEBHOOK || '').trim();
  const useN8n =
    requestedEngine === 'n8n' ||
    (requestedEngine === 'auto' && Boolean(n8nChatUrl));

  try {
    if (useN8n) {
      if (!n8nChatUrl) {
        res.status(400).json({
          error: 'N8N_CHAT_WEBHOOK is not configured. Switch chat engine to Gemini AI.',
        });
        return;
      }
      try {
        const requestId = generateId();
        const raw = (await postJsonToN8n(
          n8nChatUrl,
          process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
          {
            request_id: requestId,
            user_id: env('WORKSPACE_USER', 'workspace-owner'),
            business_id: env('WORKSPACE_ID', 'owner'),
            session_id: typeof req.body?.session_id === 'string' ? req.body.session_id : 'default',
            message,
            context: { currency: 'INR', date_from: null, date_to: null },
          },
          allowHttp
        )) as Record<string, unknown>;

        res.json({
          success: true,
          engine: 'n8n',
          answer: String(raw?.answer || 'No answer returned from n8n workflow.'),
          sources: Array.isArray(raw?.sources) ? raw.sources : [],
          suggested_questions: Array.isArray(raw?.suggested_questions)
            ? raw.suggested_questions
            : [],
        });
        return;
      } catch (n8nErr) {
        if (requestedEngine === 'n8n' || !isGeminiConfigured()) {
          throw n8nErr;
        }
        // In auto mode, gracefully fall back to built-in Gemini AI if n8n chat is unreachable
      }
    }

    const aiReply = await chatWithInvoices(message, history, workspaceInvoices);
    res.json({
      success: true,
      engine: 'gemini',
      answer: aiReply.answer,
      sources: aiReply.sources,
      suggested_questions: aiReply.suggested_questions,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI chat request failed';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/suppliers/analyse', async (req: Request, res: Response) => {
  const n8nSupplierUrl = (process.env.N8N_SUPPLIER_ANALYSIS_WEBHOOK || '').trim();
  const product = typeof req.body?.product === 'string' ? req.body.product.trim() : '';

  try {
    if (n8nSupplierUrl) {
      try {
        const requestId = generateId();
        const raw = (await postJsonToN8n(
          n8nSupplierUrl,
          process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
          {
            request_id: requestId,
            user_id: env('WORKSPACE_USER', 'workspace-owner'),
            business_id: env('WORKSPACE_ID', 'owner'),
            product: product || null,
            date_from: req.body?.date_from || null,
            date_to: req.body?.date_to || null,
          },
          allowHttp
        )) as Record<string, unknown>;

        res.json({
          success: true,
          engine: 'n8n',
          message: String(raw?.analysis || 'Supplier analysis completed via n8n.'),
          comparisons: Array.isArray(raw?.comparisons) ? raw.comparisons : [],
        });
        return;
      } catch (err) {
        if (!isGeminiConfigured()) throw err;
      }
    }

    if (isGeminiConfigured()) {
      const analysis = await analyseSuppliersWithGemini(workspaceInvoices);
      res.json({
        success: true,
        engine: 'gemini',
        message: analysis,
      });
      return;
    }

    res.json({
      success: true,
      engine: 'deterministic',
      message:
        'Price comparisons require matching specifications, units, and tax treatment. Configure GEMINI_API_KEY or N8N_SUPPLIER_ANALYSIS_WEBHOOK for AI supplier spend analysis.',
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Supplier analysis failed',
    });
  }
});

app.post('/api/reports/generate', async (req: Request, res: Response) => {
  const n8nReportUrl = (process.env.N8N_REPORT_WEBHOOK || '').trim();

  try {
    const report = generateDemoReport(workspaceInvoices, req.body || {});
    if (n8nReportUrl && req.body?.use_n8n === true) {
      const requestId = generateId();
      const raw = (await postJsonToN8n(
        n8nReportUrl,
        process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
        {
          request_id: requestId,
          user_id: env('WORKSPACE_USER', 'workspace-owner'),
          business_id: env('WORKSPACE_ID', 'owner'),
          report_type: req.body?.type,
          date_from: req.body?.date_from || null,
          date_to: req.body?.date_to || null,
          statistics: { invoice_count: workspaceInvoices.length },
        },
        allowHttp
      )) as Record<string, unknown>;
      res.json({
        success: true,
        engine: 'n8n',
        title: String(raw?.title || report.title),
        markdown: String(raw?.markdown || report.markdown),
      });
      return;
    }

    res.json({
      success: true,
      engine: 'deterministic',
      title: report.title,
      markdown: report.markdown,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid report request',
    });
  }
});

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Serve generated image assets cleanly from /src/assets/images
app.use(
  '/src/assets/images',
  express.static(path.resolve(process.cwd(), 'src/assets/images'))
);

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // Vite 8 still injects /@vite/client with a fallback WebSocket to port 24678
    // even when hmr/ws are false; serve a zero-WebSocket shim with style helpers.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url) {
  return url;
}

export class ErrorOverlay {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const clientDir = path.resolve(process.cwd(), 'dist/client');
    app.use(express.static(clientDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexFile = path.join(clientDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Client build missing');
      }
    });
  }

  const port = Number.parseInt(env('PORT', '3000'), 10) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `AuditGuard listening on http://0.0.0.0:${port} (gemini=${isGeminiConfigured()})`
    );
  });
}

void startServer();
