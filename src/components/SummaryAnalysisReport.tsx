import { useEffect, useMemo, useState } from 'react';
import { Download, Printer, Sparkles } from 'lucide-react';
import {
  api,
  type CapexProjectRecord,
  type CrmSummary,
  type DashboardMetrics,
  type EpcDashboardMetrics,
  type FacilityRecord,
  type OpexNeedRecord,
  type OpportunityRecord,
  type WorkspaceUser,
} from '../api';
import { exportSummaryReportPdf, type ReportScope } from '../utils/exportReportPdf';
import { VerificationLabel } from './VerificationLabel';

interface SummaryAnalysisReportProps {
  token: string;
  user: WorkspaceUser;
  metrics: DashboardMetrics | null;
  crmSummary: CrmSummary | null;
  facilities: FacilityRecord[];
  capex: CapexProjectRecord[];
  opex: OpexNeedRecord[];
  opportunities: OpportunityRecord[];
  sourcesCount: number;
  onSelectCompany: (companyId: string) => void;
}

export function SummaryAnalysisReport({
  token,
  user,
  metrics,
  crmSummary,
  facilities,
  capex,
  opex,
  opportunities,
  sourcesCount,
  onSelectCompany,
}: SummaryAnalysisReportProps) {
  const [scope, setScope] = useState<ReportScope>('full');
  const [epcMetrics, setEpcMetrics] = useState<EpcDashboardMetrics | null>(null);
  const [aiNarrative, setAiNarrative] = useState<string | null>(null);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getEpcDashboard(token)
      .then((res) => {
        if (active) setEpcMetrics(res);
      })
      .catch(() => {
        if (active) setEpcMetrics(null);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const mappedFacilities = useMemo(
    () => facilities.filter((f) => f.latitude != null && f.longitude != null).length,
    [facilities]
  );

  const totalPipelineUsd = useMemo(
    () => opportunities.reduce((sum, opp) => sum + (Number(opp.estimated_value_usd) || 0), 0),
    [opportunities]
  );

  const totalCatCompanies = useMemo(
    () => Math.max(1, (metrics?.by_category || []).reduce((s, c) => s + c.company_count, 0)),
    [metrics]
  );

  const maxCatCount = useMemo(
    () => Math.max(1, ...(metrics?.by_category || []).map((c) => c.company_count)),
    [metrics]
  );

  const verificationEntries = useMemo(() => {
    const entries = Object.entries(metrics?.verification_breakdown || {});
    const total = Math.max(1, entries.reduce((s, [, v]) => s + v, 0));
    return entries.map(([status, count]) => ({
      status,
      count,
      pct: Math.round((count / total) * 100),
    }));
  }, [metrics]);

  const today = new Date().toISOString().slice(0, 10);

  const handleGenerateAiNarrative = async () => {
    setGeneratingAi(true);
    setError(null);
    setNotice(null);
    try {
      const prompt =
        'Write a concise 4-bullet executive summary and strategic analysis for PT. Inovasi Teknik Asia based strictly on our live workspace database counts (industrial sectors, verification readiness, EPC contractors, CAPEX/OPEX signals, and private CRM status). Keep it factual, clearly distinguish verified vs. unverified records, and include 1 recommended next action.';
      const res = await api.assistantChat(token, {
        message: prompt,
        context: { activeRoute: 'reports-analytics' },
      });
      setAiNarrative(res.reply);
      setNotice('AI executive narrative added to report preview and PDF export.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate AI analysis narrative.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleSavePdf = async () => {
    setExportingPdf(true);
    setError(null);
    setNotice(null);
    try {
      const filename = await exportSummaryReportPdf({
        scope,
        user,
        metrics,
        epcMetrics,
        crmSummary,
        facilities,
        capex,
        opex,
        opportunities,
        sourcesCount,
        aiNarrative,
      });
      setNotice(`Saved PDF report: ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate PDF file.');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Report Scope:</span>
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
            {(
              [
                { id: 'full', label: 'Full Report' },
                { id: 'market', label: 'Market Only' },
                { id: 'crm', label: 'CRM & Pipeline' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScope(opt.id)}
                className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  scope === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={generatingAi}
            onClick={() => void handleGenerateAiNarrative()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-700" />
            {generatingAi ? 'Generating...' : aiNarrative ? 'Regenerate AI Analysis' : 'Add AI Analysis'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleSavePdf()}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingPdf ? 'Exporting PDF...' : 'Save PDF'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 print:hidden">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 print:hidden">
          {notice}
        </div>
      )}

      {/* Printable Executive Report Sheet */}
      <article className="overflow-hidden rounded-lg border border-emerald-200 bg-white print:border-0">
        {/* Branded Report Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 bg-emerald-900 px-6 py-6 text-white">
          <div className="flex items-center gap-4">
            <img
              src="/assets/aistudio/PhotoRoom-20261104_150244_c3b34f32.png"
              alt="PT. Inovasi Teknik Asia logo"
              className="h-12 w-12 shrink-0 object-contain brightness-0 invert"
            />
            <div>
              <h2 className="text-lg font-bold tracking-tight">Indonesia Market Intelligence</h2>
              <p className="text-xs font-medium text-emerald-100">
                PT. Inovasi Teknik Asia · Executive Summary &amp; Analysis Report
              </p>
            </div>
          </div>
          <div className="text-right text-[11px] text-emerald-100 tabular-nums">
            <p className="font-semibold text-white">Generated {today}</p>
            <p className="mt-0.5">{user.full_name}</p>
            <p className="text-emerald-200">({user.email})</p>
          </div>
        </header>

        <div className="p-6 space-y-8">
          {/* KPI Strip */}
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {scope === 'crm' ? (
              <>
                <KpiCard label="Customers" value={crmSummary?.customers ?? 0} sub={`${crmSummary?.partners ?? 0} partners`} />
                <KpiCard label="Prospects" value={crmSummary?.prospects ?? 0} sub="tagged accounts" />
                <KpiCard label="Contacts" value={crmSummary?.contacts ?? 0} sub={`${crmSummary?.documents ?? 0} attached docs`} />
                <KpiCard label="Open Follow-ups" value={crmSummary?.open_activities ?? 0} sub={`${crmSummary?.overdue_activities ?? 0} overdue`} />
                <KpiCard
                  label="Active Opportunities"
                  value={opportunities.length}
                  sub={totalPipelineUsd > 0 ? `USD ${totalPipelineUsd.toLocaleString()}` : 'No value set'}
                />
              </>
            ) : (
              <>
                <KpiCard label="Companies" value={metrics?.total_companies ?? 0} sub={`${metrics?.verification_breakdown.Verified ?? 0} verified`} />
                <KpiCard label="Mapped Facilities" value={mappedFacilities} sub={`of ${metrics?.total_facilities ?? facilities.length} total sites`} />
                <KpiCard label="EPC Contractors" value={epcMetrics?.total_contractors ?? 0} sub={`${epcMetrics?.project_stats.total ?? 0} project refs`} />
                <KpiCard label="Data Completeness" value={`${metrics?.average_completeness ?? 0}%`} sub={`${sourcesCount} sources`} />
                <KpiCard
                  label="Active Opportunities"
                  value={opportunities.length}
                  sub={totalPipelineUsd > 0 ? `USD ${totalPipelineUsd.toLocaleString()}` : `${capex.length} CAPEX · ${opex.length} OPEX`}
                />
              </>
            )}
          </section>

          {/* Optional AI Executive Analysis Narrative */}
          {aiNarrative && (
            <section className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900">
                  Executive Analysis Narrative (AI-Generated)
                </h3>
                <button
                  type="button"
                  onClick={() => setAiNarrative(null)}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800 print:hidden"
                >
                  Remove
                </button>
              </div>
              <div className="space-y-1.5 text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                {aiNarrative.replace(/\*\*/g, '')}
              </div>
              <p className="text-[10px] text-amber-900/80">
                AI-generated analysis grounded in live database records. Human verification required prior to external distribution.
              </p>
            </section>
          )}

          {/* Market Intelligence Sections */}
          {scope !== 'crm' && metrics && (
            <>
              {/* Sector Coverage */}
              <section className="space-y-3">
                <div className="border-b border-emerald-200 pb-2">
                  <h3 className="text-sm font-bold text-emerald-900">
                    1. Coverage Across Six Core Industrial Sectors
                  </h3>
                  <p className="text-xs text-slate-500">
                    Company master and mapped facility counts grouped by primary industrial category.
                  </p>
                </div>
                <div className="space-y-3">
                  {metrics.by_category.map((cat) => {
                    const share = Math.round((cat.company_count / totalCatCompanies) * 100);
                    return (
                      <div key={cat.id} className="space-y-1 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">
                            <span className="font-mono font-semibold text-emerald-800">{cat.code}</span>{' '}
                            {cat.name}
                          </span>
                          <span className="font-mono text-slate-600 tabular-nums">
                            {cat.company_count} cos · {cat.facility_count} sites · {share}%
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-sm bg-emerald-50">
                          <div
                            className="h-2 rounded-sm bg-emerald-700"
                            style={{ width: `${Math.round((cat.company_count / maxCatCount) * 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Verification + Provincial Footprint side-by-side */}
              <section className="grid gap-6 lg:grid-cols-2">
                <div className="space-y-3">
                  <div className="border-b border-slate-200 pb-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      2. Verification &amp; Governance Breakdown
                    </h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {metrics.pending_reviews} pending reviews · {sourcesCount} tracked sources
                    </p>
                  </div>
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-emerald-50 font-semibold text-emerald-900">
                      <tr>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Records</th>
                        <th className="px-3 py-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {verificationEntries.map((row) => (
                        <tr key={row.status}>
                          <td className="px-3 py-2">
                            <VerificationLabel status={row.status} />
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800">
                            {row.count}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500">
                            {row.pct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-3">
                  <div className="border-b border-slate-200 pb-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      3. Top Provinces by Footprint
                    </h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {metrics.by_province.length} Indonesian provinces covered
                    </p>
                  </div>
                  <div className="max-h-60 overflow-y-auto print:max-h-none">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-emerald-50 font-semibold text-emerald-900">
                        <tr>
                          <th className="px-3 py-2">Province</th>
                          <th className="px-3 py-2 text-right">Companies</th>
                          <th className="px-3 py-2 text-right">Sites</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {metrics.by_province.slice(0, 12).map((p) => (
                          <tr key={p.province}>
                            <td className="px-3 py-2 font-medium text-slate-800">{p.province}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                              {p.company_count}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {p.facility_count}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              {/* EPC Summary */}
              {epcMetrics && (
                <section className="space-y-3">
                  <div className="border-b border-slate-200 pb-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      4. EPC &amp; Engineering Contractor Ecosystem
                    </h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {epcMetrics.total_contractors} profiled EPC contractors · {epcMetrics.project_stats.total} documented project references
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {Object.entries(epcMetrics.tier_distribution).map(([tier, cnt]) => (
                      <div key={tier} className="rounded-md border border-emerald-200 bg-emerald-50/50 px-4 py-3">
                        <p className="text-xs font-medium text-emerald-900">{tier}</p>
                        <p className="mt-0.5 font-mono text-xl font-bold text-emerald-950 tabular-nums">
                          {cnt}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* CRM & Commercial Pipeline */}
          {scope !== 'market' && (
            <section className="space-y-3">
              <div className="border-b border-emerald-200 pb-2">
                <h3 className="text-sm font-bold text-emerald-900">
                  {scope === 'crm' ? '1.' : '5.'} Tenant-Private CRM &amp; Commercial Pipeline
                </h3>
                <p className="text-xs text-slate-500">
                  Internal relationship and deal records strictly separated from public-source market facts.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                <div className="rounded-md border border-slate-200 p-3.5">
                  <p className="text-slate-500">Account Classifications</p>
                  <p className="mt-1 font-mono font-bold text-slate-900 tabular-nums">
                    {crmSummary?.customers ?? 0} Customers · {crmSummary?.prospects ?? 0} Prospects
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    {crmSummary?.partners ?? 0} partners
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 p-3.5">
                  <p className="text-slate-500">Contacts &amp; Documents</p>
                  <p className="mt-1 font-mono font-bold text-slate-900 tabular-nums">
                    {crmSummary?.contacts ?? 0} Contacts · {crmSummary?.documents ?? 0} Docs
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 p-3.5">
                  <p className="text-slate-500">Activities &amp; Follow-ups</p>
                  <p className="mt-1 font-mono font-bold text-slate-900 tabular-nums">
                    {crmSummary?.open_activities ?? 0} Open
                  </p>
                  <p
                    className={`mt-0.5 text-[11px] tabular-nums ${
                      (crmSummary?.overdue_activities ?? 0) > 0
                        ? 'font-semibold text-rose-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {crmSummary?.overdue_activities ?? 0} overdue
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 p-3.5">
                  <p className="text-slate-500">Pipeline &amp; Signals</p>
                  <p className="mt-1 font-mono font-bold text-slate-900 tabular-nums">
                    {opportunities.length} Opps · {capex.length} CAPEX
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    {totalPipelineUsd > 0 ? `USD ${totalPipelineUsd.toLocaleString()}` : `${opex.length} OPEX needs`}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Incomplete Data Watchlist */}
          {scope !== 'crm' && metrics && metrics.incomplete_companies.length > 0 && (
            <section className="space-y-3">
              <div className="border-b border-emerald-200 pb-2">
                <h3 className="text-sm font-bold text-emerald-900">
                  6. Data Quality Watchlist ({metrics.incomplete_companies.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Records missing key master intelligence fields recommended for enrichment.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2">Company</th>
                      <th className="px-3 py-2">Missing Fields</th>
                      <th className="px-3 py-2 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {metrics.incomplete_companies.slice(0, 10).map((inc) => (
                      <tr key={inc.id}>
                        <td className="px-3 py-2 font-mono text-slate-500">
                          {inc.company_code || 'CMP'}
                        </td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => onSelectCompany(inc.id)}
                            className="font-semibold text-slate-900 hover:underline text-left"
                          >
                            {inc.common_name}
                          </button>
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {inc.missing_fields.join(', ')}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-amber-700 tabular-nums">
                          {inc.completeness_score}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Footer Disclaimer */}
          <footer className="border-t border-slate-200 pt-4 text-[11px] text-slate-500">
            Indonesia Market Intelligence · PT. Inovasi Teknik Asia — Confidential internal report. Verified, public-source, tenant-private CRM, and AI-generated content are explicitly separated.
          </footer>
        </div>
      </article>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string | number;
  sub: string;
}) {
  return (
    <div className="rounded-md border border-emerald-200 bg-emerald-50/50 p-3.5">
      <p className="text-[11px] font-medium text-emerald-900">{label}</p>
      <p className="mt-1 font-mono text-xl font-bold text-emerald-950 tabular-nums">{value}</p>
      <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums">{sub}</p>
    </div>
  );
}
