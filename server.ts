import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { generateDemoReport } from './src/demo/report.js';
import { seedDemoInvoices, type InvoiceRecord } from './src/demo/seed.js';
import { postInvoiceToN8n } from './src/integrations/n8n.js';
import { normalizeEnvelope, validateEnvelope } from './src/invoices/normalize.js';
import { validateDocument } from './src/validation/document.js';

function env(key: string, fallback: string): string {
  const value = process.env[key];
  return value && value !== '' ? value : fallback;
}

function generateId(): string {
  return crypto.randomBytes(16).toString('hex');
}

function constantTimeMatches(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function parseBasicAuth(headerValue: string | undefined): { user: string; pass: string } | null {
  if (!headerValue || !headerValue.startsWith('Basic ')) return null;
  try {
    const decoded = Buffer.from(headerValue.slice(6), 'base64').toString('utf8');
    const idx = decoded.indexOf(':');
    if (idx === -1) return null;
    return { user: decoded.slice(0, idx), pass: decoded.slice(idx + 1) };
  } catch {
    return null;
  }
}

const demoMode = process.env.DEMO_MODE
  ? process.env.DEMO_MODE.toLowerCase() === 'true'
  : !process.env.MONGODB_URI;

const demoInvoices: InvoiceRecord[] = demoMode ? seedDemoInvoices() : [];

interface LiveRecord {
  _id: string;
  business_id: string;
  file_hash: string;
  source_document: string;
  created_at: string;
  invoice_number: string;
  invoice_date: string;
  currency: string;
  supplier: Record<string, unknown>;
  buyer?: Record<string, unknown>;
  items?: unknown[];
  financials: Record<string, unknown>;
  audit: Record<string, unknown> | null;
  processing: Record<string, unknown> | null;
  request_id: string;
  source: string;
  [key: string]: unknown;
}

const liveRecords: LiveRecord[] = [];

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

const app = express();

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

app.use(express.json({ limit: '64kb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  const dbStatus = demoMode
    ? 'not required'
    : process.env.MONGODB_URI
      ? 'connected (in-memory fallback)'
      : 'disconnected';

  res.json({
    backend: 'ok',
    database: dbStatus,
    n8n: 'not checked',
    ai: 'unknown',
    mode: demoMode ? 'demo' : 'live',
    demo_invoice_webhook_enabled:
      demoMode && (process.env.DEMO_N8N_INVOICE_ENABLED || '').toLowerCase() === 'true',
    demo_invoice_webhook_configured:
      (process.env.N8N_INVOICE_ANALYSIS_WEBHOOK || '').trim() !== '',
  });
});

app.use('/api/internal', (_req: Request, res: Response) => {
  res.status(503).json({ error: 'Internal workflow APIs are not implemented' });
});

async function handleInvoiceUpload(req: Request, res: Response): Promise<void> {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  const uploadedFiles = [
    ...(filesMap?.file || []),
    ...(filesMap?.files || []),
  ];

  if (uploadedFiles.length === 0) {
    res.status(400).json({ error: 'Select a PDF, JPEG, PNG or WebP image' });
    return;
  }

  const demoN8nEnabled =
    (process.env.DEMO_N8N_INVOICE_ENABLED || '').toLowerCase() === 'true';
  const timeoutSecRaw = Number.parseInt(env('N8N_TIMEOUT_SECONDS', '300'), 10);
  const timeoutSec =
    Number.isFinite(timeoutSecRaw) && timeoutSecRaw >= 1 && timeoutSecRaw <= 900
      ? timeoutSecRaw
      : 300;
  const allowHttp = env('APP_ENV', 'development') === 'development';
  const workspaceId = env('WORKSPACE_ID', 'owner');

  const results: Array<Record<string, unknown>> = [];

  for (const file of uploadedFiles) {
    const result: Record<string, unknown> = {
      name: file.originalname,
      status: 'failed',
    };

    try {
      const mime = validateDocument(file.buffer);

      if (demoMode && !demoN8nEnabled) {
        result.status = 'demo';
        result.message =
          'File validated only. Set DEMO_N8N_INVOICE_ENABLED=true and configure N8N_INVOICE_ANALYSIS_WEBHOOK in .env, then restart the server to analyse it.';
        results.push(result);
        continue;
      }

      const requestId = generateId();
      const digest = crypto.createHash('sha256').update(file.buffer).digest('hex');

      let business = 'demo';
      let user = 'demo';

      if (!demoMode) {
        business = workspaceId;
        user = process.env.WORKSPACE_USER || '';
        if (!process.env.N8N_WEBHOOK_SECRET) {
          result.error = 'Set N8N_WEBHOOK_SECRET before uploading';
          results.push(result);
          continue;
        }
        const existing = liveRecords.find(
          (r) => r.business_id === business && r.file_hash === digest
        );
        if (existing) {
          result.status = 'existing';
          result.message = 'Document already imported';
          result.invoice_id = existing._id;
          results.push(result);
          continue;
        }
      }

      const rawResponse = await postInvoiceToN8n(
        {
          timeoutMs: timeoutSec * 1000,
          secret: process.env.N8N_WEBHOOK_SECRET || '',
          invoiceWebhookUrl: process.env.N8N_INVOICE_ANALYSIS_WEBHOOK || '',
          allowHttp,
        },
        file.originalname,
        file.buffer,
        mime,
        {
          request_id: requestId,
          user_id: user,
          business_id: business,
          source: 'manual',
          ticket_id: requestId,
          title: 'Invoice Image Analysis',
          description: 'Extract invoice information for human review.',
        }
      );

      let normalized: Record<string, unknown>;
      try {
        normalized = normalizeEnvelope(rawResponse, requestId);
      } catch {
        result.error = 'n8n response did not match the invoice analysis contract';
        results.push(result);
        continue;
      }

      let analysis;
      try {
        analysis = validateEnvelope(normalized, requestId);
      } catch {
        result.error = 'n8n response did not match the invoice analysis contract';
        results.push(result);
        continue;
      }

      if (!demoMode) {
        const key = generateId();
        const savedRecord: LiveRecord = {
          ...(analysis.invoice as Record<string, unknown>),
          _id: key,
          business_id: business,
          file_hash: digest,
          source_document: file.originalname,
          created_at: new Date().toISOString(),
          audit: analysis.audit,
          processing: analysis.processing,
          request_id: analysis.requestId,
          source: 'manual',
          invoice_number: String(analysis.invoice.invoice_number),
          invoice_date: String(analysis.invoice.invoice_date),
          currency: String(analysis.invoice.currency),
          supplier: analysis.invoice.supplier as Record<string, unknown>,
          financials: analysis.invoice.financials as Record<string, unknown>,
        };
        liveRecords.unshift(savedRecord);
        result.status = 'saved';
        result.invoice_id = key;
        result.message = 'Invoice and audit report saved';
      } else {
        const invoiceCopy = { ...analysis.invoice };
        for (const k of ['_id', 'id', 'business_id', 'user_id']) {
          delete invoiceCopy[k];
        }
        result.status = 'analysed';
        result.message =
          'n8n returned a validated invoice. Demo mode does not save this result.';
        result.invoice = invoiceCopy;
        result.audit = analysis.audit;
      }
    } catch (err) {
      result.error = err instanceof Error ? err.message : 'Upload failed';
    }

    results.push(result);
  }

  res.json({ results, demo: demoMode });
}

if (demoMode) {
  app.get('/api/invoices', (_req: Request, res: Response) => {
    res.json({ invoices: [...demoInvoices] });
  });

  app.get('/api/invoices/:id', (req: Request, res: Response) => {
    const found = demoInvoices.find((inv) => inv.id === req.params.id);
    if (!found) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    res.json(found);
  });

  app.delete('/api/invoices/:id', (req: Request, res: Response) => {
    const idx = demoInvoices.findIndex((inv) => inv.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    demoInvoices.splice(idx, 1);
    res.json({ success: true });
  });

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

  app.post('/api/invoices/sync-email', (_req: Request, res: Response) => {
    res.status(503).json({
      error:
        'Gmail authorization is managed by n8n and has not been configured. No email was fetched.',
    });
  });

  app.post('/api/chat', (req: Request, res: Response) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Message is required' });
      return;
    }
    const total = demoInvoices.reduce(
      (sum, inv) => sum + Number(inv.financials?.grand_total || 0),
      0
    );
    res.json({
      success: true,
      answer: `**Synthetic demo response** — the demo currently contains ${demoInvoices.length} invoices with a combined recorded value of ₹${total.toFixed(2)}. This is a fixed example, not a live AI analysis. Configure the chat webhook and complete authorization for live answers.`,
      sources: [],
      suggested_questions: [
        'Show all duplicate invoices',
        'How much GST is recorded this month?',
      ],
    });
  });

  app.post('/api/reports/generate', (req: Request, res: Response) => {
    try {
      const report = generateDemoReport(demoInvoices, req.body || {});
      res.json({
        success: true,
        title: report.title,
        markdown: report.markdown,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid report request',
      });
    }
  });

  app.post('/api/suppliers/analyse', (_req: Request, res: Response) => {
    res.json({
      success: true,
      message:
        'Synthetic demo: price comparisons require matching specifications, units and tax treatment. No savings estimate is asserted.',
    });
  });
} else {
  // Live workspace authentication and in-memory MongoDB fallback routes
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (!process.env.MONGODB_URI) {
      res.status(503).json({ error: 'MongoDB is not configured' });
      return;
    }
    const user = process.env.WORKSPACE_USER || '';
    const pass = process.env.WORKSPACE_PASSWORD || '';
    if (!user || !pass) {
      res.status(503).json({
        error: 'Configure WORKSPACE_USER and WORKSPACE_PASSWORD in .env',
      });
      return;
    }
    const creds = parseBasicAuth(req.headers.authorization);
    if (
      !creds ||
      !constantTimeMatches(creds.user, user) ||
      !constantTimeMatches(creds.pass, pass)
    ) {
      res.setHeader(
        'WWW-Authenticate',
        'Basic realm="AuditGuard workspace", charset="UTF-8"'
      );
      res.status(401).json({ error: 'Workspace sign-in required' });
      return;
    }
    if (req.method !== 'GET' && req.headers['x-auditguard-request'] !== '1') {
      res.status(403).json({ error: 'Missing workspace request header' });
      return;
    }
    next();
  });

  const liveUploadRoute = (req: Request, res: Response) => {
    uploadMiddleware(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: 'Invalid upload or file exceeds size limit' });
        return;
      }
      void handleInvoiceUpload(req, res);
    });
  };

  app.post('/api/invoices/upload', liveUploadRoute);
  app.post('/api/invoices/bulk-upload', liveUploadRoute);

  app.get('/api/dashboard', (_req: Request, res: Response) => {
    const scope = env('WORKSPACE_ID', 'owner');
    const scoped = liveRecords.filter((r) => r.business_id === scope);

    const totalsMap = new Map<
      string,
      {
        _id: string;
        count: number;
        amount: number;
        gst: number;
        gst_records: number;
        tax: number;
        tax_records: number;
      }
    >();
    const monthsMap = new Map<string, { _id: { currency: string; label: string }; amount: number }>();
    const suppliersMap = new Map<string, { _id: { currency: string; label: string }; amount: number }>();

    for (const r of scoped) {
      const currency = r.currency || 'INR';
      const fin = r.financials || {};
      const grandTotal = Number(fin.grand_total || 0);
      const hasGst =
        typeof fin.cgst === 'number' ||
        typeof fin.sgst === 'number' ||
        typeof fin.igst === 'number';
      const gstVal =
        Number(fin.cgst || 0) + Number(fin.sgst || 0) + Number(fin.igst || 0);
      const hasTax = typeof fin.tax_amount === 'number' || hasGst;
      const taxVal =
        typeof fin.tax_amount === 'number' ? Number(fin.tax_amount) : gstVal;

      const t = totalsMap.get(currency) || {
        _id: currency,
        count: 0,
        amount: 0,
        gst: 0,
        gst_records: 0,
        tax: 0,
        tax_records: 0,
      };
      t.count += 1;
      t.amount += grandTotal;
      if (hasGst) {
        t.gst += gstVal;
        t.gst_records += 1;
      }
      if (hasTax) {
        t.tax += taxVal;
        t.tax_records += 1;
      }
      totalsMap.set(currency, t);

      const monthLabel = String(r.invoice_date || '').slice(0, 7);
      const mKey = `${currency}::${monthLabel}`;
      const mEntry = monthsMap.get(mKey) || {
        _id: { currency, label: monthLabel },
        amount: 0,
      };
      mEntry.amount += grandTotal;
      monthsMap.set(mKey, mEntry);

      const supName = String(r.supplier?.name || 'Unknown');
      const sKey = `${currency}::${supName}`;
      const sEntry = suppliersMap.get(sKey) || {
        _id: { currency, label: supName },
        amount: 0,
      };
      sEntry.amount += grandTotal;
      suppliersMap.set(sKey, sEntry);
    }

    res.json({
      totals: Array.from(totalsMap.values()),
      months: Array.from(monthsMap.values()).sort((a, b) =>
        b._id.label.localeCompare(a._id.label)
      ),
      suppliers: Array.from(suppliersMap.values()).sort((a, b) => b.amount - a.amount),
    });
  });

  app.get('/api/invoices', (req: Request, res: Response) => {
    const scope = env('WORKSPACE_ID', 'owner');
    const pageRaw = Number.parseInt(String(req.query.page || '1'), 10);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 && pageRaw <= 100000 ? pageRaw : 1;
    const scoped = liveRecords.filter((r) => r.business_id === scope);
    const start = (page - 1) * 25;
    const slice = scoped.slice(start, start + 26);
    const more = slice.length > 25;
    res.json({
      invoices: slice.slice(0, 25).map((r) => ({
        _id: r._id,
        invoice_number: r.invoice_number,
        currency: r.currency,
        supplier: { name: r.supplier?.name },
        financials: { grand_total: r.financials?.grand_total },
        invoice_date: r.invoice_date,
        audit: { status: r.audit?.status },
      })),
      more,
    });
  });

  app.get('/api/invoices/:id', (req: Request, res: Response) => {
    const scope = env('WORKSPACE_ID', 'owner');
    const found = liveRecords.find(
      (r) => r.business_id === scope && r._id === req.params.id
    );
    if (!found) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    const { file_hash: _fh, business_id: _bid, ...sanitized } = found;
    res.json(sanitized);
  });
}

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({
    error: demoMode ? 'Endpoint not found' : 'Unavailable in live workspace',
  });
});

app.use(express.static(path.resolve(process.cwd(), 'static')));

const port = Number.parseInt(env('PORT', '3000'), 10) || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`AuditGuard listening on http://0.0.0.0:${port} (demo=${demoMode})`);
});
