import { AlertCircle, AlertTriangle, CheckCircle2, Clock, HelpCircle } from 'lucide-react';

interface StatusTagProps {
  status: string | null | undefined;
}

const STYLES: Record<
  string,
  { label: string; colorClass: string; Icon: typeof CheckCircle2 }
> = {
  verified: {
    label: 'Verified',
    colorClass: 'text-emerald-700',
    Icon: CheckCircle2,
  },
  paid: {
    label: 'Paid',
    colorClass: 'text-emerald-700',
    Icon: CheckCircle2,
  },
  warning: {
    label: 'Warning',
    colorClass: 'text-amber-700',
    Icon: AlertTriangle,
  },
  pending: {
    label: 'Pending',
    colorClass: 'text-amber-700',
    Icon: Clock,
  },
  review: {
    label: 'Needs review',
    colorClass: 'text-sky-700',
    Icon: Clock,
  },
  critical: {
    label: 'Critical',
    colorClass: 'text-rose-700',
    Icon: AlertCircle,
  },
  unknown: {
    label: 'Unknown',
    colorClass: 'text-slate-500',
    Icon: HelpCircle,
  },
};

export function StatusTag({ status }: StatusTagProps) {
  const key = (status || 'unknown').toLowerCase();
  const cfg = STYLES[key] || {
    label: status || 'Unknown',
    colorClass: 'text-slate-600',
    Icon: HelpCircle,
  };
  const { Icon } = cfg;

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${cfg.colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}
