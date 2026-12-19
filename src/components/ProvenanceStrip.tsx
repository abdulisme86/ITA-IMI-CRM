import { CheckCircle2, Globe, Lock, Sparkles } from 'lucide-react';

export function ProvenanceStrip() {
  return (
    <div
      aria-label="Data provenance key"
      className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-[11px] text-slate-600 print:hidden"
    >
      <span className="font-semibold text-slate-800">Data Provenance:</span>
      <span className="inline-flex items-center gap-1.5">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
        <span>
          <strong className="font-semibold text-slate-800">Verified</strong> — primary filing or reviewer sign-off
        </span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Globe className="h-3.5 w-3.5 text-sky-700 shrink-0" />
        <span>
          <strong className="font-semibold text-slate-800">Public-Source</strong> — indicated / awaiting review
        </span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Lock className="h-3.5 w-3.5 text-slate-600 shrink-0" />
        <span>
          <strong className="font-semibold text-slate-800">Tenant-Private CRM</strong> — internal relationships
        </span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 text-amber-700 shrink-0" />
        <span>
          <strong className="font-semibold text-slate-800">AI-Generated</strong> — requires human verification
        </span>
      </span>
    </div>
  );
}
