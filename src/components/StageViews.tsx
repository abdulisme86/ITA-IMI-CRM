import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import {
  api,
  type CompanyRecord,
  type CrmSummary,
  type DashboardMetrics,
  type FacilityRecord,
  type OpportunityRecord,
  type UserRole,
  type WorkspaceUser,
} from '../api';
import { formatRoleLabel } from '../navigation';
import { VerificationLabel } from './VerificationLabel';

/* -------------------------------------------------------------------------- */
/* Reusable honest Stage 5 readiness panel (zero fake/mock CRM records)       */
/* -------------------------------------------------------------------------- */
export function StageReadinessView({
  title,
  stageLabel,
  description,
  actions,
}: {
  title: string;
  stageLabel: string;
  description: string;
  actions: Array<{ label: string; onClick: () => void; primary?: boolean }>;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-8">
      <p className="text-xs font-semibold text-slate-500">{stageLabel}</p>
      <h2 className="mt-2 text-lg font-bold tracking-tight text-slate-900">{title}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">{description}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={action.onClick}
            className={`inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              action.primary
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {action.label}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* CRM Dashboard (live DB metrics + live opportunities, zero mock figures)    */
/* -------------------------------------------------------------------------- */
export function CrmDashboardView({
  metrics,
  crmSummary,
  companies,
  facilities,
  opportunities,
  onNavigate,
  onSelectCompany,
  onShowOnMap,
}: {
  metrics: DashboardMetrics | null;
  crmSummary: CrmSummary | null;
  companies: CompanyRecord[];
  facilities: FacilityRecord[];
  opportunities: OpportunityRecord[];
  onNavigate: (
    route:
      | 'companies'
      | 'customers'
      | 'prospects'
      | 'contacts'
      | 'activities'
      | 'opportunities'
      | 'sales-pipeline'
      | 'explore-map'
      | 'industry-intelligence'
  ) => void;
  onSelectCompany: (companyId: string) => void;
  onShowOnMap: (companyId: string) => void;
}) {
  const totalPipelineValue = useMemo(
    () =>
      opportunities.reduce((sum, opp) => sum + (Number(opp.estimated_value_usd) || 0), 0),
    [opportunities]
  );

  const recentCompanies = useMemo(() => companies.slice(0, 6), [companies]);
  const mappedFacilitiesCount = useMemo(
    () => facilities.filter((f) => f.latitude != null && f.longitude != null).length,
    [facilities]
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="rounded-lg border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Customers</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {crmSummary?.customers ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {crmSummary?.partners ?? 0} partners
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('prospects')}
          className="rounded-lg border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Prospects</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {crmSummary?.prospects ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            of {metrics?.total_companies ?? companies.length} master companies
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('contacts')}
          className="rounded-lg border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Contacts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {crmSummary?.contacts ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {crmSummary?.documents ?? 0} attached docs
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('activities')}
          className="rounded-lg border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Open Follow-ups</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {crmSummary?.open_activities ?? 0}
          </p>
          <p
            className={`mt-1 text-[11px] tabular-nums ${
              (crmSummary?.overdue_activities ?? 0) > 0
                ? 'font-semibold text-rose-700'
                : 'text-slate-500'
            }`}
          >
            {crmSummary?.overdue_activities ?? 0} overdue
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sales-pipeline')}
          className="rounded-lg border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Active Opportunities</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {opportunities.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {totalPipelineValue > 0
              ? `USD ${totalPipelineValue.toLocaleString()}`
              : 'No estimated value set'}
          </p>
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Recent Companies</h2>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {mappedFacilitiesCount} mapped industrial facilities ready on Explore Map
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('companies')}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              View all
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Company</th>
                  <th className="px-4 py-2.5">Province</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Map</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentCompanies.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onSelectCompany(c.id)}
                        className="font-semibold text-slate-900 hover:underline text-left"
                      >
                        {c.common_name}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {c.headquarters_province || '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <VerificationLabel status={c.verification_status} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onShowOnMap(c.id)}
                        className="text-xs font-semibold text-slate-700 hover:text-slate-900 hover:underline whitespace-nowrap"
                      >
                        Show
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-5 lg:col-span-5">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-sm font-bold text-slate-900">Recent Activities</h2>
              <button
                type="button"
                onClick={() => onNavigate('activities')}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                Manage
              </button>
            </div>
            {!crmSummary || crmSummary.recent_activities.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                No sales activities logged yet. Add calls, visits, or follow-ups from Activities or any map marker.
              </p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100">
                {crmSummary.recent_activities.slice(0, 5).map((act) => (
                  <div key={act.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{act.subject}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {act.company_name || 'Company'} · {act.activity_type} · {act.activity_date}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onShowOnMap(act.company_id)}
                      className="shrink-0 text-[11px] font-semibold text-slate-700 hover:text-slate-900 hover:underline"
                    >
                      Map
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-sm font-bold text-slate-900">Opportunities &amp; Pipeline</h2>
              <button
                type="button"
                onClick={() => onNavigate('sales-pipeline')}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                Open pipeline
              </button>
            </div>
            {opportunities.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                No commercial opportunities recorded yet.
              </p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100">
                {opportunities.slice(0, 4).map((opp) => (
                  <div key={opp.id} className="py-2.5">
                    <p className="text-xs font-semibold text-slate-900">{opp.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {opp.company_name || 'Company'} · {opp.opportunity_stage}
                      {opp.estimated_value_usd
                        ? ` · USD ${Number(opp.estimated_value_usd).toLocaleString()}`
                        : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => onNavigate('explore-map')}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Explore Map
              </button>
              <button
                type="button"
                onClick={() => onNavigate('opportunities')}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Manage Opportunities
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Sales Pipeline grouped strictly by live DB opportunities                   */
/* -------------------------------------------------------------------------- */
const PIPELINE_STAGES = [
  'Identified',
  'Qualified',
  'Engagement',
  'Proposal',
  'Negotiation',
  'Won',
];

export function SalesPipelineView({
  opportunities,
  onOpenOpportunities,
}: {
  opportunities: OpportunityRecord[];
  onOpenOpportunities: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600 tabular-nums">
          Showing <strong className="font-semibold text-slate-900">{opportunities.length}</strong> live opportunity record{opportunities.length === 1 ? '' : 's'} from your database.
        </p>
        <button
          type="button"
          onClick={onOpenOpportunities}
          className="rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
        >
          Add / Edit Opportunities
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PIPELINE_STAGES.map((stage) => {
          const items = opportunities.filter((o) => o.opportunity_stage === stage);
          const stageValue = items.reduce((s, o) => s + (Number(o.estimated_value_usd) || 0), 0);
          return (
            <div key={stage} className="rounded-lg border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <h3 className="text-xs font-bold text-slate-900">{stage}</h3>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {items.length}
                  {stageValue > 0 ? ` · $${stageValue.toLocaleString()}` : ''}
                </span>
              </div>
              <div className="divide-y divide-slate-100 p-2">
                {items.length === 0 ? (
                  <p className="px-2 py-6 text-center text-[11px] text-slate-400">
                    No deals in {stage}
                  </p>
                ) : (
                  items.map((item) => (
                    <div key={item.id} className="rounded-md px-2.5 py-2.5 hover:bg-slate-50">
                      <p className="text-xs font-semibold text-slate-900">{item.title}</p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {item.company_name || 'Unlinked company'}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <VerificationLabel status={item.verification_status} />
                        <span className="font-mono text-slate-700 tabular-nums">
                          {item.estimated_value_usd
                            ? `USD ${Number(item.estimated_value_usd).toLocaleString()}`
                            : '—'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Settings view                                                              */
/* -------------------------------------------------------------------------- */
export function SettingsView({ user }: { user: WorkspaceUser }) {
  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
        <h2 className="text-sm font-bold text-slate-900">Account Profile</h2>
        <dl className="mt-4 divide-y divide-slate-100 text-xs">
          <div className="flex justify-between gap-4 py-3">
            <dt className="text-slate-500">Full Name</dt>
            <dd className="font-semibold text-slate-900">{user.full_name}</dd>
          </div>
          <div className="flex justify-between gap-4 py-3">
            <dt className="text-slate-500">Email</dt>
            <dd className="font-mono text-slate-900">{user.email}</dd>
          </div>
          <div className="flex justify-between gap-4 py-3">
            <dt className="text-slate-500">Assigned Role</dt>
            <dd className="font-semibold text-slate-900">{formatRoleLabel(user.role)}</dd>
          </div>
        </dl>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-slate-700" />
          <h2 className="text-sm font-bold text-slate-900">Data Provenance Standards</h2>
        </div>
        <div className="mt-4 space-y-3 text-xs leading-relaxed text-slate-600">
          <p>
            <strong className="font-semibold text-slate-900">Verified:</strong> Cross-checked against primary filings, official disclosures, or human reviewer sign-off.
          </p>
          <p>
            <strong className="font-semibold text-slate-900">Indicated / To Verify:</strong> Public-source leads or candidate entries awaiting final reviewer verification.
          </p>
          <p>
            <strong className="font-semibold text-slate-900">Tenant-Private CRM:</strong> Internal customer classifications, contacts, activities, and attachments remain strictly separated from public market facts.
          </p>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin-only User Management table reading live app_users                    */
/* -------------------------------------------------------------------------- */
export function UserManagementView({ token }: { token: string }) {
  const [users, setUsers] = useState<
    Array<{
      id: string;
      email: string;
      full_name: string;
      role: UserRole;
      is_active: number;
      created_at: string;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getAdminUsers(token)
      .then((rows) => {
        if (active) {
          setUsers(rows);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load users.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Workspace Users</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Authorized internal accounts with role-based permissions.
          </p>
        </div>
        <span className="font-mono text-xs text-slate-500 tabular-nums">
          {users.length} accounts
        </span>
      </div>

      {error && (
        <div className="m-5 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="px-5 py-10 text-xs text-slate-500">Loading workspace accounts...</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Name</th>
                <th className="px-5 py-2.5">Email</th>
                <th className="px-5 py-2.5">Role</th>
                <th className="px-5 py-2.5">Status</th>
                <th className="px-5 py-2.5">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-semibold text-slate-900">{u.full_name}</td>
                  <td className="px-5 py-3 font-mono text-slate-600">{u.email}</td>
                  <td className="px-5 py-3 text-slate-700">{formatRoleLabel(u.role)}</td>
                  <td className="px-5 py-3 text-slate-700">
                    {u.is_active ? 'Active' : 'Inactive'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-500 tabular-nums">
                    {u.created_at.slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
