import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Plus, Search, X } from 'lucide-react';
import {
  api,
  type CompanyRecord,
  type ContractorTier,
  type EpcBdOpportunity,
  type EpcCapabilityDefinition,
  type EpcContractorCategory,
  type EpcContractorDetail,
  type EpcContractorRecord,
  type EpcDashboardMetrics,
  type EpcProjectReference,
  type MarketCategory,
} from '../api';
import { VerificationLabel } from './VerificationLabel';

type EpcTab = 'dashboard' | 'directory' | 'capabilities' | 'projects' | 'bd';

interface EpcModuleProps {
  token: string;
  markets: MarketCategory[];
  allCompanies: CompanyRecord[];
  canWriteResearch: boolean;
  canWriteBd: boolean;
  onNotify: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}

const CONTRACTOR_ROLES = [
  'EPC Contractor',
  'Engineering Company',
  'Mining & Infrastructure Contractor',
  'EPCI / Offshore Contractor',
  'Process & System Integrator',
  'Specialized Package Contractor',
];

const CONTRACT_TYPES = ['EPC', 'EPCM', 'EPCC', 'Construction', 'Engineering', 'Package', 'Maintenance'] as const;
const PROJECT_STATUSES = ['Active', 'Under Construction', 'Awarded', 'Planned', 'Completed', 'Historical'] as const;
const ITA_BD_ROLES = [
  'Specialist Equipment Supplier',
  'Instrumentation & Control Solution Provider',
  'Mechanical Equipment & Spare Parts Supplier',
  'Bulk Material Handling Solution Provider',
  'Process Monitoring & Measurement Solution Provider',
  'Water & Wastewater Treatment Solution Provider',
  'Industrial Maintenance & Engineering Partner',
  'Subcontractor / Specialist Package Provider',
  'Technical Support & Commissioning Partner',
] as const;
const BD_STAGES = [
  'Identified',
  'Researching',
  'Target Outreach',
  'Technical Pre-Qualification',
  'Proposal',
  'Negotiation',
  'Won',
  'Lost',
  'On Hold',
] as const;

export function EpcModule({
  token,
  markets,
  allCompanies,
  canWriteResearch,
  canWriteBd,
  onNotify,
  onError,
}: EpcModuleProps) {
  const [tab, setTab] = useState<EpcTab>('dashboard');
  const [loading, setLoading] = useState(false);

  const [categories, setCategories] = useState<EpcContractorCategory[]>([]);
  const [capabilities, setCapabilities] = useState<EpcCapabilityDefinition[]>([]);
  const [dashboard, setDashboard] = useState<EpcDashboardMetrics | null>(null);
  const [contractors, setContractors] = useState<EpcContractorRecord[]>([]);
  const [allContractorsRef, setAllContractorsRef] = useState<EpcContractorRecord[]>([]);
  const [projects, setProjects] = useState<EpcProjectReference[]>([]);
  const [bdOpps, setBdOpps] = useState<EpcBdOpportunity[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<EpcContractorDetail | null>(null);

  // Filters
  const [dirFilters, setDirFilters] = useState({
    search: '',
    contractor_tier: '',
    epc_category_id: '',
    capability_id: '',
    contractor_role: '',
    country_of_origin: '',
    verification_status: '',
  });
  const [prjFilters, setPrjFilters] = useState({
    search: '',
    contractor_company_id: '',
    market_category_id: '',
    contract_type: '',
    project_status: '',
  });
  const [bdStageFilter, setBdStageFilter] = useState('');
  const [capPhaseFilter, setCapPhaseFilter] = useState('');

  // Create forms
  const [showRegisterContractor, setShowRegisterContractor] = useState(false);
  const [registerMode, setRegisterMode] = useState<'new' | 'existing'>('new');
  const [newContractor, setNewContractor] = useState({
    company_id: '',
    legal_name: '',
    common_name: '',
    corporate_group_name: '',
    ownership_type: 'Private Domestic',
    country_of_origin: 'Indonesia',
    headquarters_province: '',
    headquarters_city: '',
    website_url: '',
    overview_summary: '',
    contractor_role: 'EPC Contractor',
    contractor_tier: 'Tier B' as ContractorTier,
    tier_rationale: '',
    indonesian_legal_entity: '',
    indonesia_office_presence: '',
    epc_capabilities_summary: '',
    main_clients: '',
    source_url: '',
    epc_category_ids: ['epc-cat-a'] as string[],
    capability_ids: [] as string[],
  });

  const [showAddProject, setShowAddProject] = useState(false);
  const [newProject, setNewProject] = useState({
    contractor_company_id: '',
    owner_company_id: '',
    owner_name_text: '',
    project_name: '',
    market_category_id: 'mkt-01',
    epc_category_id: 'epc-cat-a',
    project_subsector: '',
    project_location: '',
    project_scope: '',
    contract_type: 'EPC',
    project_value_disclosed: '',
    execution_period: '',
    project_status: 'Active',
    contractor_role: 'Lead EPC Contractor',
    source_url: '',
  });

  const [showAddBd, setShowAddBd] = useState(false);
  const [newBd, setNewBd] = useState({
    contractor_company_id: '',
    project_reference_id: '',
    owner_company_id: '',
    ita_engagement_role: ITA_BD_ROLES[0] as string,
    potential_ita_solution: '',
    opportunity_stage: 'Identified',
    estimated_value_usd: '',
    key_stakeholder: '',
    engagement_history: '',
    next_action: '',
    probability_pct: '25',
    expected_closing_date: '',
    source_reference: '',
    analyst_notes: '',
  });

  // Detail tier/capability edit state
  const [editingDetail, setEditingDetail] = useState(false);
  const [detailDraft, setDetailDraft] = useState<{
    contractor_tier: ContractorTier;
    contractor_role: string;
    tier_rationale: string;
    indonesia_office_presence: string;
    main_clients: string;
    bd_contacts: string;
    capability_ids: string[];
  } | null>(null);

  const loadAll = useCallback(
    async (cFilters = dirFilters, pFilters = prjFilters, stageFilter = bdStageFilter) => {
      setLoading(true);
      try {
        const [taxRes, dashRes, allCont, filteredCont, prjRes, bdRes] = await Promise.all([
          api.getEpcTaxonomy(token),
          api.getEpcDashboard(token),
          api.getEpcContractors(token),
          api.getEpcContractors(token, cFilters),
          api.getEpcProjects(token, pFilters),
          api.getEpcBdOpportunities(token, stageFilter ? { opportunity_stage: stageFilter } : undefined),
        ]);
        setCategories(taxRes.categories);
        setCapabilities(taxRes.capabilities);
        setDashboard(dashRes);
        setAllContractorsRef(allCont);
        setContractors(filteredCont);
        setProjects(prjRes);
        setBdOpps(bdRes);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Failed to load EPC intelligence data.');
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [token]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openContractorDetail = async (companyId: string) => {
    try {
      const detail = await api.getEpcContractorDetail(token, companyId);
      setSelectedDetail(detail);
      setEditingDetail(false);
      setDetailDraft({
        contractor_tier: detail.contractor_tier,
        contractor_role: detail.contractor_role,
        tier_rationale: detail.tier_rationale,
        indonesia_office_presence: detail.indonesia_office_presence,
        main_clients: detail.main_clients || '',
        bd_contacts: detail.bd_contacts || '',
        capability_ids: detail.capability_matrix.filter((c) => c.is_documented === 1).map((c) => c.id),
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load contractor profile.');
    }
  };

  const nonEpcMasterCompanies = useMemo(() => {
    const epcIds = new Set(allContractorsRef.map((c) => c.id));
    return allCompanies.filter((c) => !epcIds.has(c.id));
  }, [allCompanies, allContractorsRef]);

  const countriesList = useMemo(() => {
    const s = new Set<string>();
    allContractorsRef.forEach((c) => c.country_of_origin && s.add(c.country_of_origin));
    return Array.from(s).sort();
  }, [allContractorsRef]);

  const filteredCapabilities = useMemo(() => {
    if (!capPhaseFilter) return capabilities;
    return capabilities.filter((c) => c.phase_group === capPhaseFilter);
  }, [capabilities, capPhaseFilter]);

  const maxCatCount = Math.max(1, ...(dashboard?.by_category.map((c) => c.contractor_count) || [1]));
  const maxCapCount = Math.max(1, ...(dashboard?.by_capability.map((c) => c.contractor_count) || [1]));

  return (
    <div className="space-y-6">
      {/* Sub-module Header & Segmented Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            EPC Contractors &amp; Engineering Companies Intelligence
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Integrated with Company Master · Evidence-based Tier A/B/C classification · 18-Capability Matrix · Prospective PT ITA BD Pipeline
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(
            [
              ['dashboard', 'EPC Dashboard'],
              ['directory', `Contractors (${allContractorsRef.length})`],
              ['capabilities', 'Capability Matrix (18)'],
              ['projects', `Project References (${projects.length})`],
              ['bd', `PT ITA BD Pipeline (${bdOpps.length})`],
            ] as Array<[EpcTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. EPC DASHBOARD */}
      {tab === 'dashboard' && (
        <div className="space-y-6">
          {/* KPI Summary Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Tracked EPC &amp; Eng Firms</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {dashboard?.total_contractors ?? allContractorsRef.length}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                {dashboard?.verification_breakdown.Verified ?? 0} verified ·{' '}
                {dashboard?.verification_breakdown.Indicated ?? 0} indicated
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Tier A Strategic EPCs</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {dashboard?.tier_distribution['Tier A'] ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Tier B {dashboard?.tier_distribution['Tier B'] ?? 0} · Tier C{' '}
                {dashboard?.tier_distribution['Tier C'] ?? 0}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Project References</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {dashboard?.project_stats.total ?? projects.length}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                {dashboard?.project_stats.active_count ?? 0} active/awarded ·{' '}
                {dashboard?.project_stats.completed_count ?? 0} completed
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Countries Represented</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {dashboard?.by_country.length ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Domestic SOE/Private &amp; Global Hubs
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">PT ITA BD Pipeline</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700">
                {dashboard?.bd_stats.total_opportunities ?? bdOpps.length}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Across {dashboard?.bd_stats.contractors_with_bd_opps ?? 0} EPC contractors
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* By 6 Contractor Categories */}
            <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
              <h3 className="text-sm font-bold text-slate-900">
                Contractors &amp; Project References by Industrial EPC Category
              </h3>
              <div className="mt-4 space-y-3.5">
                {dashboard?.by_category.map((cat) => (
                  <div key={cat.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...dirFilters, epc_category_id: cat.id };
                          setDirFilters(next);
                          setTab('directory');
                          void loadAll(next, prjFilters, bdStageFilter);
                        }}
                        className="text-left font-medium text-slate-800 hover:underline"
                      >
                        <span className="font-mono font-semibold text-amber-700">{cat.code}</span>{' '}
                        {cat.name}
                      </button>
                      <span className="font-mono text-slate-600 tabular-nums">
                        {cat.contractor_count} firms · {cat.project_count} refs
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-sm bg-slate-100">
                      <div
                        className="h-2 rounded-sm bg-slate-900"
                        style={{ width: `${Math.round((cat.contractor_count / maxCatCount) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* By Country & Contract Type Breakdown */}
            <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6 space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Contractors by Country of Origin</h3>
                <div className="mt-3 divide-y divide-slate-100 text-xs">
                  {dashboard?.by_country.map((c) => (
                    <div key={c.country_of_origin} className="flex items-center justify-between py-2">
                      <span className="font-medium text-slate-700">{c.country_of_origin}</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {c.contractor_count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h3 className="text-sm font-bold text-slate-900">Project References by Contract Type</h3>
                <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2 text-xs">
                  {dashboard?.project_stats.by_contract_type.map((ct) => (
                    <span key={ct.contract_type} className="text-slate-600">
                      {ct.contract_type}:{' '}
                      <strong className="font-mono text-slate-900 tabular-nums">{ct.count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Engineering Capability Coverage */}
            <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
              <h3 className="text-sm font-bold text-slate-900">
                18-Capability Coverage Across EPC Contractors
              </h3>
              <div className="mt-4 max-h-80 overflow-y-auto pr-1 space-y-2.5">
                {dashboard?.by_capability.map((cap) => (
                  <div key={cap.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...dirFilters, capability_id: cap.id };
                          setDirFilters(next);
                          setTab('directory');
                          void loadAll(next, prjFilters, bdStageFilter);
                        }}
                        className="text-left text-slate-800 hover:underline truncate pr-2"
                      >
                        <span className="font-mono text-slate-500">{cap.code}</span> · {cap.name}
                      </button>
                      <span className="font-mono text-slate-700 tabular-nums shrink-0">
                        {cap.contractor_count} firms
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-sm bg-slate-100">
                      <div
                        className="h-1.5 rounded-sm bg-amber-600"
                        style={{ width: `${Math.round((cap.contractor_count / maxCapCount) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Priority Tier A BD Pipeline */}
            <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Priority Tier A Contractors &amp; BD Coverage
                </h3>
                <button
                  type="button"
                  onClick={() => setTab('bd')}
                  className="text-xs font-semibold text-amber-700 hover:underline"
                >
                  Open BD Pipeline
                </button>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Contractor</th>
                      <th className="px-3 py-2">Role</th>
                      <th className="px-3 py-2 text-right">Refs</th>
                      <th className="px-3 py-2 text-right">BD Opps</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboard?.priority_tier_a_pipeline.map((row) => (
                      <tr key={row.company_id} className="hover:bg-slate-50">
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => void openContractorDetail(row.company_id)}
                            className="text-left font-semibold text-slate-900 hover:underline"
                          >
                            <span className="font-mono text-amber-700">{row.company_code}</span>{' '}
                            {row.common_name}
                          </button>
                        </td>
                        <td className="px-3 py-2 text-slate-600">{row.contractor_role}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {row.project_count}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {row.bd_opp_count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. CONTRACTOR DIRECTORY & TIER CLASSIFICATION */}
      {tab === 'directory' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={dirFilters.search}
                  onChange={(e) => setDirFilters({ ...dirFilters, search: e.target.value })}
                  placeholder="Search contractor, CMP-ID, client..."
                  className="w-64 rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs"
                />
              </div>

              <select
                value={dirFilters.contractor_tier}
                onChange={(e) => setDirFilters({ ...dirFilters, contractor_tier: e.target.value })}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All Tiers</option>
                <option value="Tier A">Tier A — Strategic EPC</option>
                <option value="Tier B">Tier B — Mid-Tier / Specialist</option>
                <option value="Tier C">Tier C — Local / Niche</option>
              </select>

              <select
                value={dirFilters.epc_category_id}
                onChange={(e) => setDirFilters({ ...dirFilters, epc_category_id: e.target.value })}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All EPC Categories (A–F)</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.code} — {cat.name}
                  </option>
                ))}
              </select>

              <select
                value={dirFilters.capability_id}
                onChange={(e) => setDirFilters({ ...dirFilters, capability_id: e.target.value })}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All 18 Capabilities</option>
                {capabilities.map((cap) => (
                  <option key={cap.id} value={cap.id}>
                    {cap.code} · {cap.name}
                  </option>
                ))}
              </select>

              <select
                value={dirFilters.contractor_role}
                onChange={(e) => setDirFilters({ ...dirFilters, contractor_role: e.target.value })}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All Contractor Roles</option>
                {CONTRACTOR_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>

              <select
                value={dirFilters.country_of_origin}
                onChange={(e) => setDirFilters({ ...dirFilters, country_of_origin: e.target.value })}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All Countries</option>
                {countriesList.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void loadAll(dirFilters, prjFilters, bdStageFilter)}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Apply Filters
              </button>
              <button
                type="button"
                onClick={() => {
                  const clean = {
                    search: '',
                    contractor_tier: '',
                    epc_category_id: '',
                    capability_id: '',
                    contractor_role: '',
                    country_of_origin: '',
                    verification_status: '',
                  };
                  setDirFilters(clean);
                  void loadAll(clean, prjFilters, bdStageFilter);
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Reset
              </button>
            </div>

            {canWriteResearch && (
              <button
                type="button"
                onClick={() => setShowRegisterContractor(!showRegisterContractor)}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Register EPC Contractor
              </button>
            )}
          </div>

          {showRegisterContractor && canWriteResearch && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const payload: Record<string, unknown> = {
                    contractor_role: newContractor.contractor_role,
                    contractor_tier: newContractor.contractor_tier,
                    tier_rationale: newContractor.tier_rationale,
                    indonesian_legal_entity: newContractor.indonesian_legal_entity,
                    indonesia_office_presence: newContractor.indonesia_office_presence,
                    epc_capabilities_summary: newContractor.epc_capabilities_summary,
                    main_clients: newContractor.main_clients,
                    source_url: newContractor.source_url,
                    epc_category_ids: newContractor.epc_category_ids,
                    capability_ids: newContractor.capability_ids,
                  };
                  if (registerMode === 'existing') {
                    payload.company_id = newContractor.company_id;
                  } else {
                    payload.legal_name = newContractor.legal_name;
                    payload.common_name = newContractor.common_name;
                    payload.corporate_group_name = newContractor.corporate_group_name;
                    payload.ownership_type = newContractor.ownership_type;
                    payload.country_of_origin = newContractor.country_of_origin;
                    payload.headquarters_province = newContractor.headquarters_province;
                    payload.headquarters_city = newContractor.headquarters_city;
                    payload.website_url = newContractor.website_url;
                    payload.overview_summary = newContractor.overview_summary;
                  }
                  await api.registerEpcContractor(token, payload);
                  setShowRegisterContractor(false);
                  await onNotify('Registered EPC contractor into centralized Company Master.');
                  await loadAll(dirFilters, prjFilters, bdStageFilter);
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Failed to register EPC contractor.');
                }
              }}
              className="rounded-lg border border-slate-300 bg-white p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Register EPC Contractor / Engineering Company (Zero-Duplicate Master Link)
                </h3>
                <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setRegisterMode('new')}
                    className={`rounded px-2.5 py-1 text-xs font-semibold ${
                      registerMode === 'new' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    New Master Company + EPC
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegisterMode('existing')}
                    className={`rounded px-2.5 py-1 text-xs font-semibold ${
                      registerMode === 'existing' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Link Existing Master Company
                  </button>
                </div>
              </div>

              {registerMode === 'existing' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Select Existing Master Company *
                  </label>
                  <select
                    required
                    value={newContractor.company_id}
                    onChange={(e) => setNewContractor({ ...newContractor, company_id: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">Select company...</option>
                    {nonEpcMasterCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_code} — {c.common_name} ({c.legal_name})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Official Legal Name *</label>
                    <input
                      required
                      value={newContractor.legal_name}
                      onChange={(e) => setNewContractor({ ...newContractor, legal_name: e.target.value })}
                      placeholder="PT Example Engineering Indonesia"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Common / Short Name *</label>
                    <input
                      required
                      value={newContractor.common_name}
                      onChange={(e) => setNewContractor({ ...newContractor, common_name: e.target.value })}
                      placeholder="Example Engineering"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Corporate Group</label>
                    <input
                      value={newContractor.corporate_group_name}
                      onChange={(e) => setNewContractor({ ...newContractor, corporate_group_name: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Country of Origin</label>
                    <input
                      value={newContractor.country_of_origin}
                      onChange={(e) => setNewContractor({ ...newContractor, country_of_origin: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">HQ Province</label>
                    <input
                      value={newContractor.headquarters_province}
                      onChange={(e) => setNewContractor({ ...newContractor, headquarters_province: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Website URL</label>
                    <input
                      value={newContractor.website_url}
                      onChange={(e) => setNewContractor({ ...newContractor, website_url: e.target.value })}
                      placeholder="https://..."
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Contractor Role *</label>
                  <select
                    value={newContractor.contractor_role}
                    onChange={(e) => setNewContractor({ ...newContractor, contractor_role: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    {CONTRACTOR_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Tier Classification *</label>
                  <select
                    value={newContractor.contractor_tier}
                    onChange={(e) =>
                      setNewContractor({ ...newContractor, contractor_tier: e.target.value as ContractorTier })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="Tier A">Tier A — Strategic EPC</option>
                    <option value="Tier B">Tier B — Mid-Tier &amp; Specialized EPC</option>
                    <option value="Tier C">Tier C — Local / Niche Contractor</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Primary EPC Category *</label>
                  <select
                    value={newContractor.epc_category_ids[0] || ''}
                    onChange={(e) => setNewContractor({ ...newContractor, epc_category_ids: [e.target.value] })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.code} — {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Indonesian Legal Entity *</label>
                  <input
                    required
                    value={newContractor.indonesian_legal_entity}
                    onChange={(e) => setNewContractor({ ...newContractor, indonesian_legal_entity: e.target.value })}
                    placeholder="PT ... Indonesia"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Indonesia Office Presence *</label>
                  <input
                    required
                    value={newContractor.indonesia_office_presence}
                    onChange={(e) => setNewContractor({ ...newContractor, indonesia_office_presence: e.target.value })}
                    placeholder="South Jakarta office & Balikpapan site base"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Reference Source URL</label>
                  <input
                    value={newContractor.source_url}
                    onChange={(e) => setNewContractor({ ...newContractor, source_url: e.target.value })}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Evidence-Based Tier Assessment Rationale *
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={newContractor.tier_rationale}
                    onChange={(e) => setNewContractor({ ...newContractor, tier_rationale: e.target.value })}
                    placeholder="Cite disclosed Indonesian project delivery credentials, engineering office size, and contract scale..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRegisterContractor(false)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Save Contractor (Stage To Verify)
                </button>
              </div>
            </form>
          )}

          {/* Contractors Table */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Company ID</th>
                  <th className="px-4 py-3">Contractor &amp; Legal Entity</th>
                  <th className="px-4 py-3">Tier &amp; Role</th>
                  <th className="px-4 py-3">EPC Categories</th>
                  <th className="px-4 py-3">Origin / HQ</th>
                  <th className="px-4 py-3 text-right">Caps</th>
                  <th className="px-4 py-3 text-right">Refs</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contractors.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => void openContractorDetail(c.id)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-amber-700 tabular-nums whitespace-nowrap">
                      {c.company_code}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{c.common_name}</p>
                      <p className="text-[11px] text-slate-500">{c.legal_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p
                        className={`font-semibold ${
                          c.contractor_tier === 'Tier A'
                            ? 'text-emerald-700'
                            : c.contractor_tier === 'Tier B'
                            ? 'text-sky-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {c.contractor_tier}
                      </p>
                      <p className="text-[11px] text-slate-500">{c.contractor_role}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {c.epc_categories.map((cat) => `${cat.category_code}`).join(' · ') || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {c.country_of_origin || 'Indonesia'}
                      <span className="block text-[11px] text-slate-400">
                        {c.headquarters_city || c.headquarters_province || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {c.capabilities.length}/18
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {c.project_count}
                    </td>
                    <td className="px-4 py-3">
                      <VerificationLabel status={c.verification_status} />
                    </td>
                  </tr>
                ))}
                {contractors.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      {loading ? 'Loading contractors...' : 'No EPC contractors match the current filters.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. 18-CAPABILITY MATRIX */}
      {tab === 'capabilities' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                18-Capability EPC &amp; Engineering Coverage Matrix
              </h3>
              <p className="text-xs text-slate-500">
                Only capabilities documented in public disclosures and project track records are marked active.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
              {(['', 'Engineering & Studies', 'Procurement & Construction', 'Commissioning & Lifecycle'] as const).map(
                (grp) => (
                  <button
                    key={grp || 'all'}
                    type="button"
                    onClick={() => setCapPhaseFilter(grp)}
                    className={`rounded px-2.5 py-1 text-xs font-medium ${
                      capPhaseFilter === grp ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {grp || 'All Phases (18)'}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2.5">Contractor</th>
                  <th className="px-2 py-2.5">Tier</th>
                  {filteredCapabilities.map((cap) => (
                    <th key={cap.id} className="px-2 py-2.5 text-center font-mono" title={cap.name}>
                      <div className="text-[10px] text-slate-500">{cap.code}</div>
                      <div className="max-w-[90px] truncate text-[10px] font-medium text-slate-700">
                        {cap.name}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allContractorsRef.map((c) => {
                  const capSet = new Set(c.capabilities.map((x) => x.capability_id));
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="sticky left-0 bg-white px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void openContractorDetail(c.id)}
                          className="hover:underline"
                        >
                          {c.common_name}
                        </button>
                      </td>
                      <td className="px-2 py-2 font-semibold text-slate-600 whitespace-nowrap">
                        {c.contractor_tier}
                      </td>
                      {filteredCapabilities.map((cap) => (
                        <td key={cap.id} className="px-2 py-2 text-center font-mono">
                          {capSet.has(cap.id) ? (
                            <span className="font-bold text-emerald-700" title={`${c.common_name}: ${cap.name}`}>
                              ●
                            </span>
                          ) : (
                            <span className="text-slate-300">·</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. EPC PROJECT REFERENCE DATABASE */}
      {tab === 'projects' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={prjFilters.search}
                  onChange={(e) => setPrjFilters({ ...prjFilters, search: e.target.value })}
                  placeholder="Search PRJ-XXXX, project, owner..."
                  className="w-60 rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={prjFilters.market_category_id}
                onChange={(e) => setPrjFilters({ ...prjFilters, market_category_id: e.target.value })}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All Market Sectors</option>
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.name}
                  </option>
                ))}
              </select>
              <select
                value={prjFilters.contract_type}
                onChange={(e) => setPrjFilters({ ...prjFilters, contract_type: e.target.value })}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All Contract Types</option>
                {CONTRACT_TYPES.map((ct) => (
                  <option key={ct} value={ct}>
                    {ct}
                  </option>
                ))}
              </select>
              <select
                value={prjFilters.project_status}
                onChange={(e) => setPrjFilters({ ...prjFilters, project_status: e.target.value })}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All Project Statuses</option>
                {PROJECT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void loadAll(dirFilters, prjFilters, bdStageFilter)}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Filter
              </button>
            </div>

            {canWriteResearch && (
              <button
                type="button"
                onClick={() => setShowAddProject(!showAddProject)}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Project Reference
              </button>
            )}
          </div>

          {showAddProject && canWriteResearch && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.createEpcProject(token, newProject);
                  setShowAddProject(false);
                  await onNotify('Added EPC project reference (staged To Verify).');
                  await loadAll(dirFilters, prjFilters, bdStageFilter);
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Failed to create project reference.');
                }
              }}
              className="rounded-lg border border-slate-300 bg-white p-6 space-y-4"
            >
              <h3 className="text-sm font-bold text-slate-900">Record Verifiable EPC Project Reference</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">EPC Contractor *</label>
                  <select
                    required
                    value={newProject.contractor_company_id}
                    onChange={(e) => setNewProject({ ...newProject, contractor_company_id: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">Select contractor...</option>
                    {allContractorsRef.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_code} — {c.common_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Asset Owner (Master Link)</label>
                  <select
                    value={newProject.owner_company_id}
                    onChange={(e) => setNewProject({ ...newProject, owner_company_id: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">External / Unlisted Owner...</option>
                    {allCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_code} — {c.common_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Owner Display Name</label>
                  <input
                    value={newProject.owner_name_text}
                    onChange={(e) => setNewProject({ ...newProject, owner_name_text: e.target.value })}
                    placeholder="e.g., PT Freeport Indonesia"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">Project Name *</label>
                  <input
                    required
                    value={newProject.project_name}
                    onChange={(e) => setNewProject({ ...newProject, project_name: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Location (Indonesia) *</label>
                  <input
                    required
                    value={newProject.project_location}
                    onChange={(e) => setNewProject({ ...newProject, project_location: e.target.value })}
                    placeholder="Province / Industrial Estate"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Industrial Sector *</label>
                  <select
                    value={newProject.market_category_id}
                    onChange={(e) => setNewProject({ ...newProject, market_category_id: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    {markets.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Contract Type *</label>
                  <select
                    value={newProject.contract_type}
                    onChange={(e) => setNewProject({ ...newProject, contract_type: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    {CONTRACT_TYPES.map((ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Project Status *</label>
                  <select
                    value={newProject.project_status}
                    onChange={(e) => setNewProject({ ...newProject, project_status: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    {PROJECT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Contractor Role *</label>
                  <input
                    required
                    value={newProject.contractor_role}
                    onChange={(e) => setNewProject({ ...newProject, contractor_role: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Disclosed Contract Value (if public)
                  </label>
                  <input
                    value={newProject.project_value_disclosed}
                    onChange={(e) => setNewProject({ ...newProject, project_value_disclosed: e.target.value })}
                    placeholder="Leave blank if not publicly disclosed"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Source URL *</label>
                  <input
                    required
                    value={newProject.source_url}
                    onChange={(e) => setNewProject({ ...newProject, source_url: e.target.value })}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700">Technical Scope *</label>
                  <textarea
                    required
                    rows={2}
                    value={newProject.project_scope}
                    onChange={(e) => setNewProject({ ...newProject, project_scope: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddProject(false)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  Save Project Reference
                </button>
              </div>
            </form>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Project ID</th>
                  <th className="px-4 py-3">Project &amp; Scope</th>
                  <th className="px-4 py-3">EPC Contractor</th>
                  <th className="px-4 py-3">Asset Owner</th>
                  <th className="px-4 py-3">Type / Status</th>
                  <th className="px-4 py-3">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projects.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-amber-700 tabular-nums whitespace-nowrap">
                      {p.project_code}
                    </td>
                    <td className="px-4 py-3 max-w-md">
                      <p className="font-semibold text-slate-900">{p.project_name}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {p.project_location} · {p.market_code} · {p.execution_period || 'Period N/A'}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-600">{p.project_scope}</p>
                      {p.project_value_disclosed && (
                        <p className="mt-1 text-[11px] font-medium text-slate-700">
                          Disclosed Value: {p.project_value_disclosed}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void openContractorDetail(p.contractor_company_id)}
                        className="text-left font-semibold text-slate-900 hover:underline"
                      >
                        {p.contractor_name}
                      </button>
                      <p className="text-[11px] text-slate-500">
                        {p.contractor_tier} · {p.contractor_role}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {p.owner_company_name || p.owner_name_text || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="font-mono font-semibold text-slate-800">{p.contract_type}</p>
                      <p className="text-[11px] text-slate-500">{p.project_status}</p>
                      <div className="mt-1">
                        <VerificationLabel status={p.verification_status} />
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <a
                        href={p.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-amber-700 hover:underline"
                      >
                        Reference <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. PT ITA BUSINESS DEVELOPMENT INTEGRATION */}
      {tab === 'bd' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bdStageFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setBdStageFilter(val);
                  void loadAll(dirFilters, prjFilters, val);
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="">All Pipeline Stages</option>
                {BD_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <span className="text-xs text-slate-500">
                Prospective PT ITA specialist equipment, I&amp;C, bulk handling, and water solution opportunities — strictly prospective without assuming prior partnerships.
              </span>
            </div>

            {canWriteBd && (
              <button
                type="button"
                onClick={() => setShowAddBd(!showAddBd)}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add BD Opportunity
              </button>
            )}
          </div>

          {showAddBd && canWriteBd && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.createEpcBdOpportunity(token, newBd);
                  setShowAddBd(false);
                  await onNotify('Added prospective PT ITA BD opportunity.');
                  await loadAll(dirFilters, prjFilters, bdStageFilter);
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Failed to create BD opportunity.');
                }
              }}
              className="rounded-lg border border-slate-300 bg-white p-6 space-y-4"
            >
              <h3 className="text-sm font-bold text-slate-900">
                Create Prospective PT ITA EPC Engagement Opportunity
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Target EPC Contractor *</label>
                  <select
                    required
                    value={newBd.contractor_company_id}
                    onChange={(e) => setNewBd({ ...newBd, contractor_company_id: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">Select contractor...</option>
                    {allContractorsRef.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.contractor_tier} · {c.common_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Linked EPC Project</label>
                  <select
                    value={newBd.project_reference_id}
                    onChange={(e) => setNewBd({ ...newBd, project_reference_id: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">General Account Engagement</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.project_code} — {p.project_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Prospective PT ITA Role *</label>
                  <select
                    value={newBd.ita_engagement_role}
                    onChange={(e) => setNewBd({ ...newBd, ita_engagement_role: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    {ITA_BD_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Stage</label>
                  <select
                    value={newBd.opportunity_stage}
                    onChange={(e) => setNewBd({ ...newBd, opportunity_stage: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  >
                    {BD_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Target Department / Stakeholder</label>
                  <input
                    value={newBd.key_stakeholder}
                    onChange={(e) => setNewBd({ ...newBd, key_stakeholder: e.target.value })}
                    placeholder="e.g., Procurement & Instrumentation Lead"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Probability (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newBd.probability_pct}
                    onChange={(e) => setNewBd({ ...newBd, probability_pct: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700">Potential PT ITA Solution *</label>
                  <input
                    required
                    value={newBd.potential_ita_solution}
                    onChange={(e) => setNewBd({ ...newBd, potential_ita_solution: e.target.value })}
                    placeholder="e.g., Boiler feedwater analyzers, process flow instrumentation, or filtration skids..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700">Next Action *</label>
                  <input
                    required
                    value={newBd.next_action}
                    onChange={(e) => setNewBd({ ...newBd, next_action: e.target.value })}
                    placeholder="e.g., Submit vendor pre-qualification dossier to Jakarta EPC procurement desk"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddBd(false)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  Save BD Opportunity
                </button>
              </div>
            </form>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Target EPC Contractor</th>
                  <th className="px-4 py-3">Linked Project / Owner</th>
                  <th className="px-4 py-3">Prospective PT ITA Role &amp; Solution</th>
                  <th className="px-4 py-3">Stakeholder &amp; Next Action</th>
                  <th className="px-4 py-3">Stage &amp; Prob.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bdOpps.map((bd) => (
                  <tr key={bd.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void openContractorDetail(bd.contractor_company_id)}
                        className="text-left font-semibold text-slate-900 hover:underline"
                      >
                        <span className="font-mono text-amber-700">{bd.contractor_code}</span>{' '}
                        {bd.contractor_name}
                      </button>
                      <p className="text-[11px] text-slate-500">{bd.contractor_tier}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">
                        {bd.project_code ? `${bd.project_code} · ${bd.project_name}` : 'Account-level pursuit'}
                      </p>
                      {bd.owner_company_name && (
                        <p className="text-[11px] text-slate-500">Asset Owner: {bd.owner_company_name}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 max-w-md">
                      <p className="font-semibold text-slate-800">{bd.ita_engagement_role}</p>
                      <p className="mt-0.5 text-[11px] text-slate-600">{bd.potential_ita_solution}</p>
                    </td>
                    <td className="px-4 py-3 max-w-sm">
                      <p className="font-medium text-slate-700">{bd.key_stakeholder || '—'}</p>
                      <p className="mt-0.5 text-[11px] text-slate-600">Next: {bd.next_action}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {canWriteBd ? (
                        <select
                          value={bd.opportunity_stage}
                          onChange={async (e) => {
                            try {
                              await api.updateEpcBdOpportunity(token, bd.id, {
                                opportunity_stage: e.target.value,
                              });
                              await onNotify(`Updated BD stage to ${e.target.value}.`);
                              await loadAll(dirFilters, prjFilters, bdStageFilter);
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Failed to update BD stage.');
                            }
                          }}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900"
                        >
                          {BD_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-semibold text-slate-900">{bd.opportunity_stage}</span>
                      )}
                      {bd.probability_pct !== null && bd.probability_pct !== undefined && (
                        <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                          {bd.probability_pct}% prob. · {bd.expected_closing_date || 'Target TBD'}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CONTRACTOR PROFILE INSPECTOR PANEL */}
      {selectedDetail && (
        <div className="rounded-lg border border-slate-300 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-bold text-amber-700">{selectedDetail.company_code}</span>
                <span className="text-slate-400">·</span>
                <span className="font-semibold text-slate-900">{selectedDetail.contractor_tier}</span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-600">{selectedDetail.contractor_role}</span>
                <span className="text-slate-400">·</span>
                <VerificationLabel status={selectedDetail.epc_verification_status} />
              </div>
              <h3 className="mt-1.5 text-xl font-bold text-slate-900">
                {selectedDetail.common_name}{' '}
                <span className="font-normal text-slate-500">— {selectedDetail.legal_name}</span>
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Indonesian Legal Entity: {selectedDetail.indonesian_legal_entity} · Origin:{' '}
                {selectedDetail.country_of_origin || 'Indonesia'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {canWriteResearch && (
                <button
                  type="button"
                  onClick={() => setEditingDetail(!editingDetail)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {editingDetail ? 'Cancel Edit' : 'Update Tier & Capabilities'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close EPC contractor detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {editingDetail && detailDraft ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.updateEpcContractor(token, selectedDetail.id, detailDraft);
                  await onNotify(`Updated EPC tier & capability profile for ${selectedDetail.common_name}.`);
                  await loadAll(dirFilters, prjFilters, bdStageFilter);
                  await openContractorDetail(selectedDetail.id);
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Update failed.');
                }
              }}
              className="space-y-4 border-b border-slate-200 pb-5"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Tier Classification</label>
                  <select
                    value={detailDraft.contractor_tier}
                    onChange={(e) =>
                      setDetailDraft({ ...detailDraft, contractor_tier: e.target.value as ContractorTier })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                  >
                    <option value="Tier A">Tier A — Strategic EPC</option>
                    <option value="Tier B">Tier B — Mid-Tier &amp; Specialized</option>
                    <option value="Tier C">Tier C — Local / Niche</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Contractor Role</label>
                  <select
                    value={detailDraft.contractor_role}
                    onChange={(e) => setDetailDraft({ ...detailDraft, contractor_role: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                  >
                    {CONTRACTOR_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">Tier Rationale</label>
                  <textarea
                    rows={2}
                    value={detailDraft.tier_rationale}
                    onChange={(e) => setDetailDraft({ ...detailDraft, tier_rationale: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Indonesia Office Presence</label>
                  <input
                    value={detailDraft.indonesia_office_presence}
                    onChange={(e) =>
                      setDetailDraft({ ...detailDraft, indonesia_office_presence: e.target.value })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Main Clients</label>
                  <input
                    value={detailDraft.main_clients}
                    onChange={(e) => setDetailDraft({ ...detailDraft, main_clients: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">Documented Capabilities (18-Matrix)</p>
                <div className="grid gap-1.5 sm:grid-cols-3">
                  {capabilities.map((cap) => {
                    const checked = detailDraft.capability_ids.includes(cap.id);
                    return (
                      <label key={cap.id} className="inline-flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...detailDraft.capability_ids, cap.id]
                              : detailDraft.capability_ids.filter((id) => id !== cap.id);
                            setDetailDraft({ ...detailDraft, capability_ids: next });
                          }}
                        />
                        <span>
                          <span className="font-mono text-slate-400">{cap.code}</span> {cap.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Save Contractor Updates
                </button>
              </div>
            </form>
          ) : (
            <div className="grid gap-6 md:grid-cols-2 text-xs">
              <div className="space-y-3">
                <div>
                  <p className="font-semibold text-slate-700">Tier Assessment Rationale ({selectedDetail.tier_assessment_date})</p>
                  <p className="mt-1 text-slate-600 leading-relaxed">{selectedDetail.tier_rationale}</p>
                </div>
                <div>
                  <p className="font-semibold text-slate-700">Indonesia Office &amp; Operations</p>
                  <p className="mt-1 text-slate-600">{selectedDetail.indonesia_office_presence}</p>
                </div>
                <div>
                  <p className="font-semibold text-slate-700">Main Clients / Asset Owners</p>
                  <p className="mt-1 text-slate-600">{selectedDetail.main_clients || '—'}</p>
                </div>
                {selectedDetail.bd_contacts && (
                  <div>
                    <p className="font-semibold text-slate-700">BD / Commercial Desk</p>
                    <p className="mt-1 text-slate-600">{selectedDetail.bd_contacts}</p>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <p className="font-semibold text-slate-700">Technical Capability Breakdown</p>
                <p className="text-slate-600">
                  <strong className="text-slate-800">Engineering:</strong>{' '}
                  {selectedDetail.engineering_capabilities || '—'}
                </p>
                <p className="text-slate-600">
                  <strong className="text-slate-800">Construction:</strong>{' '}
                  {selectedDetail.construction_capabilities || '—'}
                </p>
                <p className="text-slate-600">
                  <strong className="text-slate-800">Procurement:</strong>{' '}
                  {selectedDetail.procurement_capabilities || '—'}
                </p>
                <p className="text-slate-600">
                  <strong className="text-slate-800">Commissioning:</strong>{' '}
                  {selectedDetail.commissioning_capabilities || '—'}
                </p>
                <p className="text-slate-600">
                  <strong className="text-slate-800">Maintenance / O&amp;M:</strong>{' '}
                  {selectedDetail.maintenance_capabilities || '—'}
                </p>
              </div>
            </div>
          )}

          {/* 18-Capability Checklist Readout */}
          <div className="border-t border-slate-200 pt-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              18-Capability Matrix Coverage ({selectedDetail.capability_matrix.filter((c) => c.is_documented === 1).length}/18 Documented)
            </h4>
            <div className="mt-3 grid gap-2 sm:grid-cols-3 text-xs">
              {selectedDetail.capability_matrix.map((cap) => (
                <div key={cap.id} className="flex items-center gap-2">
                  <span className={`font-mono font-bold ${cap.is_documented ? 'text-emerald-700' : 'text-slate-300'}`}>
                    {cap.is_documented ? '✓' : '—'}
                  </span>
                  <span className={cap.is_documented ? 'font-medium text-slate-900' : 'text-slate-400'}>
                    {cap.code} · {cap.name}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Linked Project References & BD Opportunities */}
          <div className="grid gap-6 border-t border-slate-200 pt-4 md:grid-cols-2 text-xs">
            <div>
              <h4 className="font-bold text-slate-900">
                Linked Indonesia Project References ({selectedDetail.projects.length})
              </h4>
              {selectedDetail.projects.length === 0 ? (
                <p className="mt-2 text-slate-500">No project references linked yet.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100">
                  {selectedDetail.projects.map((p) => (
                    <div key={p.id} className="py-2.5">
                      <p className="font-semibold text-slate-900">
                        <span className="font-mono text-amber-700">{p.project_code}</span> · {p.project_name}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        {p.contract_type} · {p.project_status} · {p.project_location}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-bold text-slate-900">
                Prospective PT ITA BD Pipeline ({selectedDetail.bd_opportunities.length})
              </h4>
              {selectedDetail.bd_opportunities.length === 0 ? (
                <p className="mt-2 text-slate-500">No active BD pursuit mapped for this contractor yet.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100">
                  {selectedDetail.bd_opportunities.map((bd) => (
                    <div key={bd.id} className="py-2.5">
                      <p className="font-semibold text-slate-900">
                        {bd.ita_engagement_role} ·{' '}
                        <span className="text-amber-700">{bd.opportunity_stage}</span>
                      </p>
                      <p className="mt-0.5 text-slate-600">{bd.potential_ita_solution}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
