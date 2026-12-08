import { useState } from 'react';
import { ArrowRight, FileCheck2, ShieldAlert, Workflow, Sparkles } from 'lucide-react';
import heroWorkspaceImg from '../../assets/images/hero_audit_workspace_1796712069340.jpg';
import workflowPipelineImg from '../../assets/images/workflow_pipeline_visual_1796712069174.jpg';

interface LandingPageProps {
  onOpenWorkspace: (initialView?: 'dashboard' | 'chat' | 'upload') => void;
}

export function LandingPage({ onOpenWorkspace }: LandingPageProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [pipeImgFailed, setPipeImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            AuditGuard AI
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#capabilities"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#workflow"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Workflow
            </a>
            <a
              href="#architecture"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <button
              type="button"
              onClick={() => onOpenWorkspace('chat')}
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              AI Assistant
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onOpenWorkspace('dashboard')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Open Workspace</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Split */}
      <section id="top" className="max-w-7xl mx-auto px-6 pt-14 pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-sm font-semibold text-emerald-700 tracking-wide mb-4">
              Invoice extraction, verification, and audit intelligence
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.12] mb-6">
              Turn every supplier invoice into verified financial intelligence.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
              Upload PDFs or snap invoice photos, extract structured line items with Gemini AI,
              verify tax calculations before payment, and query your entire invoice ledger in plain
              language.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onOpenWorkspace('dashboard')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Launch Dashboard</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onOpenWorkspace('upload')}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Upload an Invoice</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[320px] rounded-xl overflow-hidden border border-slate-200 bg-slate-900">
              {!heroImgFailed ? (
                <img
                  src={heroWorkspaceImg}
                  alt="Finance controller reviewing structured commercial invoices and ledger records"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col justify-between p-8 bg-slate-900 text-slate-100">
                  <FileCheck2 className="w-10 h-10 text-emerald-400" />
                  <div>
                    <p className="font-display text-xl font-bold mb-2">
                      Structured Invoice Review
                    </p>
                    <p className="text-sm text-slate-300">
                      Automated line-item validation, duplicate detection, and tax verification.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Metric Strip */}
        <div
          id="capabilities"
          className="mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
        >
          <div className="p-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-500">Document formats</span>
              <FileCheck2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            </div>
            <p className="font-display text-xl font-bold text-slate-950 tabular-nums">
              PDF, PNG, JPEG, WebP
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Magic-byte &amp; 20MP dimension validation
            </p>
          </div>
          <div className="p-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-500">Vision OCR engine</span>
              <Workflow className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            </div>
            <p className="font-display text-xl font-bold text-slate-950">
              Gemini AI Vision
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Photo &amp; PDF line-item extraction
            </p>
          </div>
          <div className="p-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-500">Audit protection</span>
              <ShieldAlert className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            </div>
            <p className="font-display text-xl font-bold text-slate-950">
              Duplicate &amp; Math Flags
            </p>
            <p className="text-xs text-slate-500 mt-1">
              SHA-256 deduplication &amp; line-total checks
            </p>
          </div>
          <div className="p-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-500">AI ledger chat</span>
              <Sparkles className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            </div>
            <p className="font-display text-xl font-bold text-slate-950">
              Grounded Q&amp;A
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Direct invoice citations across your inbox
            </p>
          </div>
        </div>
      </section>

      {/* Workflow Architecture Section */}
      <section id="workflow" className="bg-slate-900 text-slate-100 py-20">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6">
              <p className="text-sm font-semibold text-emerald-400 mb-3">
                Controlled automation pipeline
              </p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-white mb-6">
                Built for purchasing teams who verify before they pay.
              </h2>

              <div id="architecture" className="space-y-6">
                <div className="border-t border-slate-800 pt-4">
                  <h3 className="font-display text-base font-semibold text-white">
                    01. Byte-level intake &amp; deduplication
                  </h3>
                  <p className="text-sm text-slate-400 mt-1 leading-relaxed">
                    Every upload is checked against file headers, image bounds, and workspace
                    SHA-256 hashes before extraction runs.
                  </p>
                </div>
                <div className="border-t border-slate-800 pt-4">
                  <h3 className="font-display text-base font-semibold text-white">
                    02. Gemini multimodal photo &amp; PDF extraction
                  </h3>
                  <p className="text-sm text-slate-400 mt-1 leading-relaxed">
                    Capture camera photos or upload scanned documents to extract suppliers, dates,
                    GST components, and line items with schema validation.
                  </p>
                </div>
                <div className="border-t border-slate-800 pt-4">
                  <h3 className="font-display text-base font-semibold text-white">
                    03. Deterministic tax &amp; discrepancy auditing
                  </h3>
                  <p className="text-sm text-slate-400 mt-1 leading-relaxed">
                    CGST, SGST, IGST, and generic VAT are tracked separately without assumptions.
                    Flagged calculations prompt human review.
                  </p>
                </div>
                <div className="border-t border-slate-800 pt-4">
                  <h3 className="font-display text-base font-semibold text-white">
                    04. Conversational AI assistant
                  </h3>
                  <p className="text-sm text-slate-400 mt-1 leading-relaxed">
                    Ask natural-language questions about supplier spend, duplicate invoices, or tax
                    exposure with clickable report citations.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950 aspect-video">
                {!pipeImgFailed ? (
                  <img
                    src={workflowPipelineImg}
                    alt="Isometric pipeline showing invoice extraction, validation, and ledger analytics"
                    referrerPolicy="no-referrer"
                    onError={() => setPipeImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center p-8 text-slate-400 text-sm">
                    Automated Invoice Audit Pipeline
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200 py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span>AuditGuard AI · Invoice intelligence &amp; financial audit workspace</span>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onOpenWorkspace('dashboard')}
              className="hover:text-slate-900 transition-colors"
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => onOpenWorkspace('chat')}
              className="hover:text-slate-900 transition-colors"
            >
              AI Assistant
            </button>
            <button
              type="button"
              onClick={() => onOpenWorkspace('upload')}
              className="hover:text-slate-900 transition-colors"
            >
              Upload Invoice
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
