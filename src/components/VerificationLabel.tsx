import { AlertTriangle, CheckCircle2, Clock, HelpCircle, XCircle } from 'lucide-react';
import type { VerificationStatus } from '../api';

export function VerificationLabel({ status }: { status: VerificationStatus | string }) {
  if (status === 'Verified') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        Verified
      </span>
    );
  }
  if (status === 'Indicated') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 whitespace-nowrap">
        <HelpCircle className="h-3.5 w-3.5 shrink-0" />
        Indicated
      </span>
    );
  }
  if (status === 'Conflicting') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        Conflicting
      </span>
    );
  }
  if (status === 'Outdated') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        Outdated
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      To Verify
    </span>
  );
}
