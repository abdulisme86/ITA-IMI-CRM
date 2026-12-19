import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  api,
  type AssistantMapCommand,
  type AuditLogRecord,
  type CapexProjectRecord,
  type ClaimRecord,
  type CompanyDetailRecord,
  type CompanyRecord,
  type CorporateRelationshipRecord,
  type CrmAlertsResponse,
  type CrmSummary,
  type DashboardMetrics,
  type DuplicateCheckResult,
  type EquipmentAssetRecord,
  type EvidenceRecord,
  type FacilityRecord,
  type FacilityType,
  type MarketCategory,
  type OpexNeedRecord,
  type OpportunityRecord,
  type ProcessRecord,
  type ReviewQueueItem,
  type SourceRecord,
  type WorkspaceUser,
} from '../api';
import { type NavRouteId } from '../navigation';
import { AppShell } from './AppShell';
import { CompanyDetailPanel } from './CompanyDetailPanel';
import {
  CrmAccountsView,
  CrmActivitiesView,
  CrmContactsView,
} from './CrmViews';
import { EpcModule } from './EpcModule';
import { GlobalAiAssistant } from './GlobalAiAssistant';
import { ImportExportPanel } from './ImportExportPanel';
import { IndonesiaMapWorkspace } from './IndonesiaMapWorkspace';
import { LoginScreen } from './LoginScreen';
import { ProvenanceStrip } from './ProvenanceStrip';
import {
  CrmDashboardView,
  SalesPipelineView,
  SettingsView,
  UserManagementView,
} from './StageViews';
import { SummaryAnalysisReport } from './SummaryAnalysisReport';
import { VerificationLabel } from './VerificationLabel';

const SESSION_KEY = 'ita_imi_session_token';

export function WorkspaceApp() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(SESSION_KEY));
  const [user, setUser] = useState<WorkspaceUser | null>(null);
  const [route, setRoute] = useState<NavRouteId>('explore-map');
  const [focusCompanyId, setFocusCompanyId] = useState<string | null>(null);
  const [mapCommand, setMapCommand] = useState<{ seq: number; command: AssistantMapCommand } | null>(null);
  const [selectedMapCompany, setSelectedMapCompany] = useState<{ id: string; name: string } | null>(null);
  const [industryTab, setIndustryTab] = useState<'facilities' | 'epc'>('facilities');
  const [reportsTab, setReportsTab] = useState<
    'summary-report' | 'review' | 'evidence' | 'import-export' | 'audit'
  >('summary-report');

  // Login form state
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Workspace datasets
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [markets, setMarkets] = useState<MarketCategory[]>([]);
  const [facilityTypes, setFacilityTypes] = useState<FacilityType[]>([]);
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [allCompaniesRef, setAllCompaniesRef] = useState<CompanyRecord[]>([]);
  const [selectedCompanyDetail, setSelectedCompanyDetail] = useState<CompanyDetailRecord | null>(null);
  const [relationships, setRelationships] = useState<CorporateRelationshipRecord[]>([]);
  const [facilities, setFacilities] = useState<FacilityRecord[]>([]);
  const [processes, setProcesses] = useState<ProcessRecord[]>([]);
  const [equipment, setEquipment] = useState<EquipmentAssetRecord[]>([]);
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [capex, setCapex] = useState<CapexProjectRecord[]>([]);
  const [opex, setOpex] = useState<OpexNeedRecord[]>([]);
  const [opportunities, setOpportunities] = useState<OpportunityRecord[]>([]);
  const [reviewQueue, setReviewQueue] = useState<ReviewQueueItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [crmSummary, setCrmSummary] = useState<CrmSummary | null>(null);
  const [crmAlerts, setCrmAlerts] = useState<CrmAlertsResponse | null>(null);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantTab, setAssistantTab] = useState<'chat' | 'alerts'>('chat');

  const [loading, setLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // Multi-dimensional filters for Companies & Facilities
  const [companyFilters, setCompanyFilters] = useState({
    search: '',
    market_category_id: '',
    subsector_id: '',
    province: '',
    country_of_origin: '',
    verification_status: '',
    operating_status: '',
  });
  const [facilityFilters, setFacilityFilters] = useState({
    search: '',
    facility_type_id: '',
    province: '',
    operating_status: '',
    verification_status: '',
  });

  // Duplicate pre-check state
  const [dupCheck, setDupCheck] = useState<DuplicateCheckResult | null>(null);
  const [showCreateCompany, setShowCreateCompany] = useState(false);

  // Creation forms
  const [newCompany, setNewCompany] = useState({
    legal_name: '',
    common_name: '',
    previous_names: '',
    corporate_group_name: '',
    parent_company_id: '',
    entity_role: 'Operating Company',
    ownership_type: 'Private Domestic',
    country_of_origin: 'Indonesia',
    business_classification: '',
    main_commodities: '',
    market_category_id: 'mkt-01',
    subsector_id: '',
    headquarters_province: '',
    headquarters_city: '',
    website_url: '',
    source_url: '',
    source_title: '',
    overview_summary: '',
  });
  const [newRelationship, setNewRelationship] = useState({
    parent_company_id: '',
    child_company_id: '',
    relationship_type: 'Parent-Subsidiary',
    ownership_pct: '',
    notes: '',
  });
  const [newFacility, setNewFacility] = useState({
    company_id: '',
    facility_type_id: 'ft-plant',
    name: '',
    province: '',
    regency_or_city: '',
    industrial_estate: '',
    latitude: '',
    longitude: '',
    main_products: '',
    capacity_summary: '',
    installed_lines: '',
    process_technology: '',
    utilities_systems: '',
    overview_summary: '',
  });
  const [newEquipment, setNewEquipment] = useState({
    facility_id: '',
    asset_name: '',
    equipment_category: 'Pumps & Fluid Handling',
    manufacturer_name: '',
    capacity_rating: '',
    quantity: '1',
  });
  const [newSource, setNewSource] = useState({
    source_url: '',
    publisher: '',
    title: '',
    source_type: 'Corporate Filing',
  });
  const [newEvidence, setNewEvidence] = useState({
    source_id: '',
    document_location: '',
    excerpt_text: '',
  });
  const [newClaim, setNewClaim] = useState({
    entity_type: 'company',
    entity_id: '',
    claim_field: 'capacity_summary',
    claim_value: '',
    evidence_item_id: '',
  });
  const [newCapex, setNewCapex] = useState({
    company_id: '',
    facility_id: '',
    project_name: '',
    project_type: 'Expansion',
    project_stage: 'Feasibility',
    estimated_value_usd: '',
    technical_scope: '',
  });
  const [newOpex, setNewOpex] = useState({
    company_id: '',
    facility_id: '',
    need_title: '',
    need_category: 'Maintenance & Spare Parts',
    recurrence: 'Recurring',
    technical_details: '',
  });
  const [newOpp, setNewOpp] = useState({
    company_id: '',
    facility_id: '',
    title: '',
    opportunity_stage: 'Identified',
    estimated_value_usd: '',
    qualification_notes: '',
  });
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewPublic, setReviewPublic] = useState<Record<string, boolean>>({});

  const loadWorkspaceData = useCallback(
    async (activeToken: string, compF = companyFilters, facF = facilityFilters) => {
      setLoading(true);
      setBannerError(null);
      try {
        const meRes = await api.me(activeToken);
        setUser(meRes.user);

        const [
          mStats,
          mkts,
          ftypes,
          allComps,
          comps,
          rels,
          facs,
          procs,
          eqs,
          srcs,
          evs,
          clms,
          cpx,
          opx,
          opps,
          logs,
          crmSum,
        ] = await Promise.all([
          api.getDashboardMetrics(activeToken),
          api.getPublicMarkets(),
          api.getFacilityTypes(activeToken),
          api.getCompanies(activeToken),
          api.getCompanies(activeToken, compF),
          api.getCorporateRelationships(activeToken),
          api.getFacilities(activeToken, facF),
          api.getProcesses(activeToken),
          api.getEquipment(activeToken),
          api.getSources(activeToken),
          api.getEvidence(activeToken),
          api.getClaims(activeToken),
          api.getCapexProjects(activeToken),
          api.getOpexNeeds(activeToken),
          api.getOpportunities(activeToken),
          api.getAuditLogs(activeToken),
          api.getCrmSummary(activeToken).catch(() => null),
        ]);

        setMetrics(mStats);
        setMarkets(mkts);
        setFacilityTypes(ftypes);
        setAllCompaniesRef(allComps);
        setCompanies(comps);
        setRelationships(rels);
        setFacilities(facs);
        setProcesses(procs);
        setEquipment(eqs);
        setSources(srcs);
        setEvidence(evs);
        setClaims(clms);
        setCapex(cpx);
        setOpex(opx);
        setOpportunities(opps);
        setAuditLogs(logs);
        setCrmSummary(crmSum);

        if (['admin', 'lead_researcher', 'reviewer'].includes(meRes.user.role)) {
          const rq = await api.getReviewQueue(activeToken);
          setReviewQueue(rq);
        } else {
          setReviewQueue([]);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Session expired or invalid.';
        if (message.toLowerCase().includes('token') || message.includes('401')) {
          localStorage.removeItem(SESSION_KEY);
          setToken(null);
          setUser(null);
        } else {
          setBannerError(message);
        }
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const refreshCrmAlerts = useCallback(async (activeToken?: string) => {
    const tk = activeToken ?? token;
    if (!tk) return;
    setAlertsLoading(true);
    try {
      const nextAlerts = await api.getCrmAlerts(tk);
      setCrmAlerts(nextAlerts);
    } catch {
      // keep previous alerts on transient error
    } finally {
      setAlertsLoading(false);
    }
  }, [token]);

  const refreshCrmSummary = useCallback(async () => {
    if (!token) return;
    try {
      const next = await api.getCrmSummary(token);
      setCrmSummary(next);
    } catch {
      // keep previous summary on transient error
    }
    void refreshCrmAlerts(token);
  }, [token, refreshCrmAlerts]);

  useEffect(() => {
    if (token) {
      void loadWorkspaceData(token);
      void refreshCrmAlerts(token);
    }
  }, [token, loadWorkspaceData, refreshCrmAlerts]);

  useEffect(() => {
    if (!token || !user) return;
    const timer = window.setInterval(() => {
      void refreshCrmAlerts(token);
    }, 60000);
    return () => window.clearInterval(timer);
  }, [token, user, refreshCrmAlerts]);

  const provinceOptions = useMemo(() => {
    const s = new Set<string>();
    allCompaniesRef.forEach((c) => c.headquarters_province && s.add(c.headquarters_province));
    metrics?.by_province.forEach((p) => p.province && s.add(p.province));
    return Array.from(s).sort();
  }, [allCompaniesRef, metrics]);

  const selectedMarketSubsectors = useMemo(() => {
    const found = markets.find((m) => m.id === (companyFilters.market_category_id || newCompany.market_category_id));
    return found?.subsectors || [];
  }, [markets, companyFilters.market_category_id, newCompany.market_category_id]);

  const filterSubsectors = useMemo(() => {
    const found = markets.find((m) => m.id === companyFilters.market_category_id);
    return found?.subsectors || [];
  }, [markets, companyFilters.market_category_id]);

  const handleLogin = async (email: string, password: string) => {
    setLoggingIn(true);
    setLoginError(null);
    try {
      const res = await api.login(email, password);
      localStorage.setItem(SESSION_KEY, res.access_token);
      setToken(res.access_token);
      setUser(res.user);
      setRoute('explore-map');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(SESSION_KEY);
    setToken(null);
    setUser(null);
    setRoute('explore-map');
  };

  const notifyAndReload = async (message: string) => {
    setBannerNotice(message);
    if (token) {
      await loadWorkspaceData(token, companyFilters, facilityFilters);
      if (selectedCompanyDetail) {
        try {
          const refreshed = await api.getCompanyDetail(token, selectedCompanyDetail.id);
          setSelectedCompanyDetail(refreshed);
        } catch {
          setSelectedCompanyDetail(null);
        }
      }
    }
  };

  const openCompanyDetail = async (companyId: string) => {
    if (!token) return;
    try {
      const detail = await api.getCompanyDetail(token, companyId);
      setSelectedCompanyDetail(detail);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to load company detail.');
    }
  };

  if (!token || !user) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        loading={loggingIn}
        error={loginError}
      />
    );
  }

  const canWriteResearch = ['admin', 'lead_researcher', 'researcher'].includes(user.role);
  const canWriteBd = ['admin', 'lead_researcher', 'sales_manager', 'researcher'].includes(user.role);
  const canArchive = ['admin', 'lead_researcher'].includes(user.role);

  const pendingReviewsCount = reviewQueue.filter((r) => r.status === 'Pending').length;
  const maxCategoryCount = Math.max(1, ...(metrics?.by_category.map((c) => c.company_count) || [1]));

  const jumpToCompany = (companyId: string) => {
    setRoute('companies');
    setBannerNotice(null);
    setBannerError(null);
    void openCompanyDetail(companyId);
  };

  return (
    <AppShell
      user={user}
      activeRoute={route}
      onSelectRoute={(next) => {
        setRoute(next);
        setBannerNotice(null);
        setBannerError(null);
      }}
      onLogout={handleLogout}
      onRefresh={() => {
        void loadWorkspaceData(token, companyFilters, facilityFilters);
        void refreshCrmAlerts(token);
      }}
      loading={loading}
      pendingReviewsCount={pendingReviewsCount}
      crmAlertCount={(crmAlerts?.summary.critical ?? 0) + (crmAlerts?.summary.warning ?? 0)}
      crmCriticalCount={crmAlerts?.summary.critical ?? 0}
      onOpenAlerts={() => {
        setAssistantTab('alerts');
        setAssistantOpen(true);
      }}
    >
      <div className={route === 'explore-map' ? '' : 'space-y-6'}>
          {bannerError && route !== 'explore-map' && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {bannerError}
            </div>
          )}
          {bannerNotice && route !== 'explore-map' && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {bannerNotice}
            </div>
          )}

          {[
            'companies',
            'company-relationships',
            'industry-intelligence',
            'market-analysis',
            'investment-expansion',
            'reports-analytics',
          ].includes(route) && <ProvenanceStrip />}

          {/* WORKSPACE: EXPLORE MAP (DEFAULT LANDING PAGE — 2D MAPLIBRE GL JS) */}
          {route === 'explore-map' && (
            <IndonesiaMapWorkspace
              token={token}
              markets={markets}
              canWriteCrm={canWriteBd}
              onCrmChanged={() => void refreshCrmSummary()}
              focusCompanyId={focusCompanyId}
              onFocusHandled={() => setFocusCompanyId(null)}
              mapCommand={mapCommand}
              onMapCommandHandled={() => setMapCommand(null)}
              onSelectedCompanyChange={setSelectedMapCompany}
              onOpenCompanyProfile={jumpToCompany}
              onOpenOpportunities={() => setRoute('opportunities')}
            />
          )}

          {/* WORKSPACE: CRM DASHBOARD */}
          {route === 'crm-dashboard' && (
            <CrmDashboardView
              metrics={metrics}
              crmSummary={crmSummary}
              companies={allCompaniesRef}
              facilities={facilities}
              opportunities={opportunities}
              onNavigate={(target) => setRoute(target)}
              onSelectCompany={jumpToCompany}
              onShowOnMap={(companyId) => {
                setFocusCompanyId(companyId);
                setRoute('explore-map');
              }}
            />
          )}

          {/* CRM MANAGEMENT (TENANT-PRIVATE, LINKED TO COMPANY MASTER) */}
          {route === 'customers' && (
            <CrmAccountsView
              token={token}
              defaultStatus="Customer"
              allCompanies={allCompaniesRef}
              canWrite={canWriteBd}
              onSelectCompany={jumpToCompany}
              onShowOnMap={(companyId) => {
                setFocusCompanyId(companyId);
                setRoute('explore-map');
              }}
              onChanged={() => void refreshCrmSummary()}
            />
          )}

          {route === 'prospects' && (
            <CrmAccountsView
              token={token}
              defaultStatus="Prospect"
              allCompanies={allCompaniesRef}
              canWrite={canWriteBd}
              onSelectCompany={jumpToCompany}
              onShowOnMap={(companyId) => {
                setFocusCompanyId(companyId);
                setRoute('explore-map');
              }}
              onChanged={() => void refreshCrmSummary()}
            />
          )}

          {route === 'contacts' && (
            <CrmContactsView
              token={token}
              allCompanies={allCompaniesRef}
              facilities={facilities}
              canWrite={canWriteBd}
              onShowOnMap={(companyId) => {
                setFocusCompanyId(companyId);
                setRoute('explore-map');
              }}
              onChanged={() => void refreshCrmSummary()}
            />
          )}

          {route === 'sales-pipeline' && (
            <SalesPipelineView
              opportunities={opportunities}
              onOpenOpportunities={() => setRoute('opportunities')}
            />
          )}

          {route === 'activities' && (
            <CrmActivitiesView
              token={token}
              allCompanies={allCompaniesRef}
              canWrite={canWriteBd}
              onShowOnMap={(companyId) => {
                setFocusCompanyId(companyId);
                setRoute('explore-map');
              }}
              onChanged={() => void refreshCrmSummary()}
            />
          )}

          {/* MARKET INTELLIGENCE: INDUSTRY INTELLIGENCE (Facilities + EPC sub-tabs) */}
          {route === 'industry-intelligence' && (
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
              <button
                type="button"
                onClick={() => setIndustryTab('facilities')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  industryTab === 'facilities'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Plants &amp; Facilities ({facilities.length})
              </button>
              <button
                type="button"
                onClick={() => setIndustryTab('epc')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  industryTab === 'epc'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                EPC &amp; Engineering
              </button>
            </div>
          )}

          {/* MARKET INTELLIGENCE: REPORTS & ANALYTICS (Summary Report + Governance sub-tabs) */}
          {route === 'reports-analytics' && (
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit print:hidden">
              {(
                [
                  { id: 'summary-report', label: 'Summary & Analysis Report' },
                  { id: 'review', label: `Review Queue (${pendingReviewsCount})` },
                  { id: 'evidence', label: `Sources & Claims (${sources.length})` },
                  { id: 'import-export', label: 'Import / Export' },
                  { id: 'audit', label: `Audit Logs (${auditLogs.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReportsTab(tab.id)}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    reportsTab === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {route === 'reports-analytics' && reportsTab === 'summary-report' && (
            <SummaryAnalysisReport
              token={token}
              user={user}
              metrics={metrics}
              crmSummary={crmSummary}
              facilities={facilities}
              capex={capex}
              opex={opex}
              opportunities={opportunities}
              sourcesCount={sources.length}
              onSelectCompany={jumpToCompany}
            />
          )}

          {/* ADMINISTRATION: SETTINGS & USER MANAGEMENT */}
          {route === 'settings' && <SettingsView user={user} />}
          {route === 'user-management' && user.role === 'admin' && (
            <UserManagementView token={token} />
          )}

          {/* MARKET ANALYSIS (existing Analytics Dashboard metrics) */}
          {route === 'market-analysis' && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Total Companies</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                    {metrics?.total_companies ?? allCompaniesRef.length}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {metrics?.verification_breakdown.Verified ?? 0} verified ·{' '}
                    {(metrics?.verification_breakdown['To Verify'] ?? 0) +
                      (metrics?.verification_breakdown.Indicated ?? 0)}{' '}
                    pending/indicated
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Total Plants &amp; Facilities</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                    {metrics?.total_facilities ?? facilities.length}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {metrics?.operational_facilities ?? 0} operational ·{' '}
                    {metrics?.non_operational_facilities ?? 0} non-operational
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Corporate Groups</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                    {metrics?.corporate_groups_count ?? 0}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {metrics?.corporate_relationships_count ?? 0} mapped hierarchy links
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Data Completeness</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {metrics?.average_completeness ?? 0}%
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {metrics?.incomplete_companies.length ?? 0} records with missing fields
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Review Queue</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                    {metrics?.pending_reviews ?? pendingReviewsCount}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    CAPEX {capex.length} · OPEX {opex.length} · Opps {opportunities.length}
                  </p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-12">
                {/* Category Coverage */}
                <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
                  <h2 className="text-base font-bold text-slate-900">
                    Coverage Across Six Industrial Categories
                  </h2>
                  <div className="mt-4 space-y-3.5">
                    {metrics?.by_category.map((cat) => (
                      <div key={cat.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-800">
                            <span className="font-mono font-semibold text-amber-700">{cat.code}</span>{' '}
                            {cat.name}
                          </span>
                          <span className="font-mono text-slate-600 tabular-nums">
                            {cat.company_count} cos · {cat.facility_count} plants
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-sm bg-slate-100">
                          <div
                            className="h-2 rounded-sm bg-slate-900"
                            style={{ width: `${Math.round((cat.company_count / maxCategoryCount) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Provincial Footprint */}
                <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
                  <h2 className="text-base font-bold text-slate-900">
                    Facilities &amp; Companies by Province
                  </h2>
                  <div className="mt-4 max-h-64 overflow-y-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 font-semibold text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Province</th>
                          <th className="px-3 py-2 text-right">Companies</th>
                          <th className="px-3 py-2 text-right">Plants / Facilities</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {metrics?.by_province.map((p) => (
                          <tr key={p.province}>
                            <td className="px-3 py-2 font-medium text-slate-800">{p.province}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                              {p.company_count}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {p.facility_count}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Data Quality & Missing Info Watchlist */}
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
                  <h2 className="text-base font-bold text-slate-900">
                    Data Quality &amp; Missing Information Watchlist
                  </h2>
                  {metrics && metrics.incomplete_companies.length === 0 ? (
                    <p className="mt-4 text-xs text-emerald-700">
                      All active company records currently meet 100% of required master fields.
                    </p>
                  ) : (
                    <div className="mt-4 divide-y divide-slate-100 text-xs">
                      {metrics?.incomplete_companies.map((inc) => (
                        <div key={inc.id} className="flex items-start justify-between gap-4 py-2.5">
                          <div>
                            <button
                              type="button"
                              onClick={() => {
                                setRoute('companies');
                                void openCompanyDetail(inc.id);
                              }}
                              className="font-semibold text-slate-900 hover:text-amber-700 hover:underline text-left"
                            >
                              {inc.company_code || 'CMP'} · {inc.common_name}
                            </button>
                            <p className="text-slate-500">
                              Missing: {inc.missing_fields.join(', ')}
                            </p>
                          </div>
                          <span className="font-mono font-semibold text-amber-700 tabular-nums">
                            {inc.completeness_score}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6">
                  <h2 className="text-base font-bold text-slate-900">Recent Workspace Activity</h2>
                  <div className="mt-4 overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 font-semibold text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Timestamp</th>
                          <th className="px-3 py-2">Actor</th>
                          <th className="px-3 py-2">Action</th>
                          <th className="px-3 py-2">Target</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {auditLogs.slice(0, 8).map((log) => (
                          <tr key={log.id}>
                            <td className="px-3 py-2.5 font-mono text-slate-500 tabular-nums">
                              {log.created_at.slice(0, 19)}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700">{log.actor_email || 'System'}</td>
                            <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">{log.action}</td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {log.schema_name}.{log.table_name}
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

          {/* COMPANY MASTER DATABASE */}
          {route === 'companies' && (
            <div className="space-y-6">
              {/* Filter Bar + Actions */}
              <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      National Industrial Company Master ({companies.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Filter across market category, subsector, province, country of origin, and
                      verification status.
                    </p>
                  </div>
                  {canWriteResearch && (
                    <button
                      type="button"
                      onClick={() => setShowCreateCompany(!showCreateCompany)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {showCreateCompany ? 'Hide New Company Form' : 'Add Company Record'}
                    </button>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadWorkspaceData(token, companyFilters, facilityFilters);
                  }}
                  className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
                >
                  <div className="relative sm:col-span-2">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      value={companyFilters.search}
                      onChange={(e) => setCompanyFilters({ ...companyFilters, search: e.target.value })}
                      placeholder="Name, CMP ID, group, former name..."
                      className="w-full rounded-md border border-slate-300 py-1.5 pl-8 pr-2.5 text-xs"
                    />
                  </div>
                  <select
                    value={companyFilters.market_category_id}
                    onChange={(e) =>
                      setCompanyFilters({
                        ...companyFilters,
                        market_category_id: e.target.value,
                        subsector_id: '',
                      })
                    }
                    className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">All Market Categories</option>
                    {markets.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} {m.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={companyFilters.subsector_id}
                    disabled={!companyFilters.market_category_id}
                    onChange={(e) => setCompanyFilters({ ...companyFilters, subsector_id: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs disabled:opacity-50"
                  >
                    <option value="">All Subsectors</option>
                    {filterSubsectors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={companyFilters.province}
                    onChange={(e) => setCompanyFilters({ ...companyFilters, province: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">All Provinces</option>
                    {provinceOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <select
                      value={companyFilters.verification_status}
                      onChange={(e) =>
                        setCompanyFilters({ ...companyFilters, verification_status: e.target.value })
                      }
                      className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="">All Status</option>
                      <option value="Verified">Verified</option>
                      <option value="Indicated">Indicated</option>
                      <option value="To Verify">To Verify</option>
                      <option value="Outdated">Outdated</option>
                      <option value="Conflicting">Conflicting</option>
                    </select>
                    <button
                      type="submit"
                      className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Filter
                    </button>
                  </div>
                </form>
              </div>

              {showCreateCompany && canWriteResearch && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBannerError(null);
                    try {
                      await api.createCompany(token, newCompany);
                      setDupCheck(null);
                      setNewCompany({
                        legal_name: '',
                        common_name: '',
                        previous_names: '',
                        corporate_group_name: '',
                        parent_company_id: '',
                        entity_role: 'Operating Company',
                        ownership_type: 'Private Domestic',
                        country_of_origin: 'Indonesia',
                        business_classification: '',
                        main_commodities: '',
                        market_category_id: 'mkt-01',
                        subsector_id: '',
                        headquarters_province: '',
                        headquarters_city: '',
                        website_url: '',
                        source_url: '',
                        source_title: '',
                        overview_summary: '',
                      });
                      setShowCreateCompany(false);
                      await notifyAndReload('Company created with unique CMP ID and queued for verification.');
                    } catch (err) {
                      setBannerError(err instanceof Error ? err.message : 'Failed to create company.');
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      New Company Master Record (Automatic Normalization &amp; Duplicate Control)
                    </h3>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api.checkDuplicateCompany(token, {
                          legal_name: newCompany.legal_name,
                          common_name: newCompany.common_name,
                          previous_names: newCompany.previous_names,
                        });
                        setDupCheck(res);
                      }}
                      className="rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Check Duplicate Name
                    </button>
                  </div>

                  {dupCheck && (
                    <div
                      className={`rounded-md border px-3 py-2 text-xs ${
                        dupCheck.is_duplicate
                          ? 'border-rose-200 bg-rose-50 text-rose-800'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      {dupCheck.is_duplicate
                        ? `Duplicate detected (${dupCheck.normalized_name}): ${dupCheck.matches
                            .map((m) => `${m.common_name} [${m.company_code}] — ${m.match_reason}`)
                            .join('; ')}`
                        : `No duplicate found for normalized key "${dupCheck.normalized_name}". Safe to add.`}
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Official Legal Name *</label>
                      <input
                        required
                        value={newCompany.legal_name}
                        onChange={(e) => setNewCompany({ ...newCompany, legal_name: e.target.value })}
                        placeholder="PT Example Industrial Tbk"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Common Name *</label>
                      <input
                        required
                        value={newCompany.common_name}
                        onChange={(e) => setNewCompany({ ...newCompany, common_name: e.target.value })}
                        placeholder="Example Industrial"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Previous Name(s)</label>
                      <input
                        value={newCompany.previous_names}
                        onChange={(e) => setNewCompany({ ...newCompany, previous_names: e.target.value })}
                        placeholder="Separate historical names with ;"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Corporate Group</label>
                      <input
                        value={newCompany.corporate_group_name}
                        onChange={(e) => setNewCompany({ ...newCompany, corporate_group_name: e.target.value })}
                        placeholder="e.g., MIND ID Group"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Parent Company</label>
                      <select
                        value={newCompany.parent_company_id}
                        onChange={(e) => setNewCompany({ ...newCompany, parent_company_id: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        <option value="">None / Independent</option>
                        {allCompaniesRef.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.company_code} · {c.common_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Entity Role</label>
                      <select
                        value={newCompany.entity_role}
                        onChange={(e) => setNewCompany({ ...newCompany, entity_role: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        <option value="Operating Company">Operating Company</option>
                        <option value="Parent / Holding">Parent / Holding</option>
                        <option value="Subsidiary">Subsidiary</option>
                        <option value="Joint Venture">Joint Venture</option>
                        <option value="Asset Owner">Asset Owner</option>
                        <option value="Plant Operator">Plant Operator</option>
                        <option value="Industrial Estate Operator">Industrial Estate Operator</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Primary Market</label>
                      <select
                        value={newCompany.market_category_id}
                        onChange={(e) =>
                          setNewCompany({ ...newCompany, market_category_id: e.target.value, subsector_id: '' })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        {markets.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.code} {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Subsector</label>
                      <select
                        value={newCompany.subsector_id}
                        onChange={(e) => setNewCompany({ ...newCompany, subsector_id: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        <option value="">Unspecified</option>
                        {selectedMarketSubsectors.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Ownership / Origin</label>
                      <div className="mt-1 grid grid-cols-2 gap-2">
                        <select
                          value={newCompany.ownership_type}
                          onChange={(e) => setNewCompany({ ...newCompany, ownership_type: e.target.value })}
                          className="rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                        >
                          <option value="Private Domestic">Private Domestic</option>
                          <option value="SOE">SOE</option>
                          <option value="Publicly Listed">Publicly Listed</option>
                          <option value="Multinational">Multinational</option>
                          <option value="Joint Venture">Joint Venture</option>
                        </select>
                        <input
                          value={newCompany.country_of_origin}
                          onChange={(e) => setNewCompany({ ...newCompany, country_of_origin: e.target.value })}
                          placeholder="Indonesia"
                          className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">HQ Province</label>
                      <input
                        value={newCompany.headquarters_province}
                        onChange={(e) => setNewCompany({ ...newCompany, headquarters_province: e.target.value })}
                        placeholder="DKI Jakarta"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Main Commodities</label>
                      <input
                        value={newCompany.main_commodities}
                        onChange={(e) => setNewCompany({ ...newCompany, main_commodities: e.target.value })}
                        placeholder="Nickel, Ammonia, Cement..."
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Primary Source URL</label>
                      <input
                        value={newCompany.source_url}
                        onChange={(e) => setNewCompany({ ...newCompany, source_url: e.target.value })}
                        placeholder="https://..."
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Company Profile</label>
                    <textarea
                      rows={2}
                      value={newCompany.overview_summary}
                      onChange={(e) => setNewCompany({ ...newCompany, overview_summary: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCreateCompany(false)}
                      className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Save Company Candidate
                    </button>
                  </div>
                </form>
              )}

              {selectedCompanyDetail && (
                <CompanyDetailPanel
                  token={token}
                  detail={selectedCompanyDetail}
                  markets={markets}
                  canEdit={canWriteResearch}
                  onClose={() => setSelectedCompanyDetail(null)}
                  onShowOnMap={(companyId) => {
                    setFocusCompanyId(companyId);
                    setRoute('explore-map');
                  }}
                  onUpdated={notifyAndReload}
                  onError={setBannerError}
                />
              )}

              <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">ID &amp; Company</th>
                      <th className="px-4 py-3">Group &amp; Origin</th>
                      <th className="px-4 py-3">Market Categories</th>
                      <th className="px-4 py-3">HQ</th>
                      <th className="px-4 py-3">Plants</th>
                      <th className="px-4 py-3">Completeness</th>
                      <th className="px-4 py-3">Verification</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {companies.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => void openCompanyDetail(c.id)}
                            className="text-left group"
                          >
                            <p className="font-mono text-[11px] font-semibold text-amber-700 tabular-nums">
                              {c.company_code || '—'}
                            </p>
                            <p className="font-semibold text-slate-900 group-hover:underline">
                              {c.common_name}
                            </p>
                            <p className="text-slate-500">{c.legal_name}</p>
                          </button>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          <p className="font-medium text-slate-800">{c.corporate_group_name || '—'}</p>
                          <p>
                            {c.ownership_type || '—'} · {c.country_of_origin || 'Indonesia'}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-600 max-w-xs">
                          {c.market_links?.map((ml) => `${ml.market_code} ${ml.market_name}`).join(' · ') || '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{c.headquarters_province || '—'}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                          {c.facility_count ?? 0}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums font-semibold text-slate-800">
                          {c.completeness_score ?? 0}%
                        </td>
                        <td className="px-4 py-3">
                          <VerificationLabel status={c.verification_status} />
                        </td>
                        <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void openCompanyDetail(c.id)}
                            className="font-semibold text-slate-800 hover:underline"
                          >
                            Inspect
                          </button>
                          {canArchive && (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.archiveCompany(token, c.id);
                                await notifyAndReload('Company archived.');
                              }}
                              className="font-medium text-rose-700 hover:underline"
                            >
                              Archive
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CORPORATE GROUPS & HIERARCHY */}
          {route === 'company-relationships' && (
            <div className="grid gap-6 lg:grid-cols-12">
              {canWriteResearch && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBannerError(null);
                    try {
                      await api.createCorporateRelationship(token, newRelationship);
                      setNewRelationship({
                        parent_company_id: '',
                        child_company_id: '',
                        relationship_type: 'Parent-Subsidiary',
                        ownership_pct: '',
                        notes: '',
                      });
                      await notifyAndReload('Corporate relationship mapped.');
                    } catch (err) {
                      setBannerError(err instanceof Error ? err.message : 'Failed to map relationship.');
                    }
                  }}
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-4 h-fit"
                >
                  <h2 className="text-base font-bold text-slate-900">Map Corporate Structure</h2>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Parent / Holding / Owner *</label>
                    <select
                      required
                      value={newRelationship.parent_company_id}
                      onChange={(e) =>
                        setNewRelationship({ ...newRelationship, parent_company_id: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                    >
                      <option value="">Select parent entity...</option>
                      {allCompaniesRef.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.company_code} · {c.common_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Subsidiary / JV / Operator *</label>
                    <select
                      required
                      value={newRelationship.child_company_id}
                      onChange={(e) =>
                        setNewRelationship({ ...newRelationship, child_company_id: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                    >
                      <option value="">Select subsidiary or affiliate...</option>
                      {allCompaniesRef.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.company_code} · {c.common_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Relationship Type</label>
                      <select
                        value={newRelationship.relationship_type}
                        onChange={(e) =>
                          setNewRelationship({ ...newRelationship, relationship_type: e.target.value })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
                      >
                        <option value="Parent-Subsidiary">Parent-Subsidiary</option>
                        <option value="Joint Venture">Joint Venture</option>
                        <option value="Asset Owner-Operator">Asset Owner-Operator</option>
                        <option value="Industrial Estate Tenant">Industrial Estate Tenant</option>
                        <option value="Operating Affiliate">Operating Affiliate</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Ownership %</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={newRelationship.ownership_pct}
                        onChange={(e) =>
                          setNewRelationship({ ...newRelationship, ownership_pct: e.target.value })
                        }
                        placeholder="e.g. 51.23"
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Structure Notes</label>
                    <input
                      value={newRelationship.notes}
                      onChange={(e) => setNewRelationship({ ...newRelationship, notes: e.target.value })}
                      placeholder="Control or operating mandate notes..."
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-md bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Save Corporate Link
                  </button>
                </form>
              )}

              <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-8">
                <h2 className="text-base font-bold text-slate-900">
                  Corporate Group &amp; Subsidiary Mapping ({relationships.length})
                </h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5">Parent / Holding</th>
                        <th className="px-3 py-2.5">Relationship</th>
                        <th className="px-3 py-2.5">Subsidiary / Operating Entity</th>
                        <th className="px-3 py-2.5">Stake</th>
                        <th className="px-3 py-2.5">Verification</th>
                        <th className="px-3 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {relationships.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-3">
                            <p className="font-mono text-[11px] text-amber-700">{r.parent_code}</p>
                            <p className="font-semibold text-slate-900">{r.parent_name}</p>
                          </td>
                          <td className="px-3 py-3 text-slate-700">
                            <p className="font-medium">{r.relationship_type}</p>
                            {r.notes && <p className="text-slate-500">{r.notes}</p>}
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-mono text-[11px] text-amber-700">{r.child_code}</p>
                            <p className="font-semibold text-slate-900">{r.child_name}</p>
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-slate-700">
                            {r.ownership_pct !== null && r.ownership_pct !== undefined
                              ? `${r.ownership_pct}%`
                              : '—'}
                          </td>
                          <td className="px-3 py-3">
                            <VerificationLabel status={r.verification_status} />
                          </td>
                          <td className="px-3 py-3 text-right">
                            {canArchive && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.deleteCorporateRelationship(token, r.id);
                                  await notifyAndReload('Relationship removed.');
                                }}
                                className="text-rose-700 hover:underline"
                              >
                                Remove
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* PLANTS, FACILITIES & ASSETS */}
          {route === 'industry-intelligence' && industryTab === 'facilities' && (
            <div className="space-y-6">
              {/* Filter Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadWorkspaceData(token, companyFilters, facilityFilters);
                }}
                className="rounded-lg border border-slate-200 bg-white p-4 grid gap-2.5 sm:grid-cols-5"
              >
                <input
                  value={facilityFilters.search}
                  onChange={(e) => setFacilityFilters({ ...facilityFilters, search: e.target.value })}
                  placeholder="Plant ID, name, product..."
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
                <select
                  value={facilityFilters.facility_type_id}
                  onChange={(e) =>
                    setFacilityFilters({ ...facilityFilters, facility_type_id: e.target.value })
                  }
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Facility Types</option>
                  {facilityTypes.map((ft) => (
                    <option key={ft.id} value={ft.id}>
                      {ft.name}
                    </option>
                  ))}
                </select>
                <select
                  value={facilityFilters.province}
                  onChange={(e) => setFacilityFilters({ ...facilityFilters, province: e.target.value })}
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Provinces</option>
                  {provinceOptions.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <select
                  value={facilityFilters.operating_status}
                  onChange={(e) =>
                    setFacilityFilters({ ...facilityFilters, operating_status: e.target.value })
                  }
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Operational Status</option>
                  <option value="Active">Active</option>
                  <option value="Under Construction">Under Construction</option>
                  <option value="Planned">Planned</option>
                  <option value="Idle">Idle</option>
                  <option value="Decommissioned">Decommissioned</option>
                </select>
                <button
                  type="submit"
                  className="rounded-md bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Filter Plants ({facilities.length})
                </button>
              </form>

              <div className="grid gap-6 lg:grid-cols-2">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBannerError(null);
                    try {
                      await api.createFacility(token, newFacility);
                      setNewFacility({
                        company_id: '',
                        facility_type_id: 'ft-plant',
                        name: '',
                        province: '',
                        regency_or_city: '',
                        industrial_estate: '',
                        latitude: '',
                        longitude: '',
                        main_products: '',
                        capacity_summary: '',
                        installed_lines: '',
                        process_technology: '',
                        utilities_systems: '',
                        overview_summary: '',
                      });
                      await notifyAndReload('Plant / facility created with PLT ID and queued for review.');
                    } catch (err) {
                      setBannerError(err instanceof Error ? err.message : 'Failed to create facility.');
                    }
                  }}
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-6"
                >
                  <h2 className="text-base font-bold text-slate-900">Add Industrial Plant / Facility</h2>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Parent Company *</label>
                      <select
                        required
                        value={newFacility.company_id}
                        onChange={(e) => setNewFacility({ ...newFacility, company_id: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                      >
                        <option value="">Select company...</option>
                        {allCompaniesRef.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.company_code} · {c.common_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Facility Type *</label>
                      <select
                        required
                        value={newFacility.facility_type_id}
                        onChange={(e) => setNewFacility({ ...newFacility, facility_type_id: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                      >
                        {facilityTypes.map((ft) => (
                          <option key={ft.id} value={ft.id}>
                            {ft.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Plant / Site Name *</label>
                      <input
                        required
                        value={newFacility.name}
                        onChange={(e) => setNewFacility({ ...newFacility, name: e.target.value })}
                        placeholder="Morowali HPAL Plant"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Province *</label>
                      <input
                        required
                        value={newFacility.province}
                        onChange={(e) => setNewFacility({ ...newFacility, province: e.target.value })}
                        placeholder="Central Sulawesi"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">City / Regency</label>
                      <input
                        value={newFacility.regency_or_city}
                        onChange={(e) => setNewFacility({ ...newFacility, regency_or_city: e.target.value })}
                        placeholder="Morowali"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Industrial Estate</label>
                      <input
                        value={newFacility.industrial_estate}
                        onChange={(e) => setNewFacility({ ...newFacility, industrial_estate: e.target.value })}
                        placeholder="Optional estate name"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Main Products</label>
                      <input
                        value={newFacility.main_products}
                        onChange={(e) => setNewFacility({ ...newFacility, main_products: e.target.value })}
                        placeholder="MHP, Ammonia, Cement"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Production Capacity</label>
                      <input
                        value={newFacility.capacity_summary}
                        onChange={(e) => setNewFacility({ ...newFacility, capacity_summary: e.target.value })}
                        placeholder="60,000 tpa MHP"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Process Technology</label>
                      <input
                        value={newFacility.process_technology}
                        onChange={(e) => setNewFacility({ ...newFacility, process_technology: e.target.value })}
                        placeholder="RKEF / HPAL / Kraft Pulping"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Utilities Systems</label>
                      <input
                        value={newFacility.utilities_systems}
                        onChange={(e) => setNewFacility({ ...newFacility, utilities_systems: e.target.value })}
                        placeholder="WTP, WWTP, Captive Power"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Save Facility Record
                  </button>
                </form>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBannerError(null);
                    try {
                      await api.createEquipment(token, newEquipment);
                      setNewEquipment({
                        facility_id: '',
                        asset_name: '',
                        equipment_category: 'Pumps & Fluid Handling',
                        manufacturer_name: '',
                        capacity_rating: '',
                        quantity: '1',
                      });
                      await notifyAndReload('Installed equipment asset recorded.');
                    } catch (err) {
                      setBannerError(err instanceof Error ? err.message : 'Failed to save asset.');
                    }
                  }}
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 h-fit"
                >
                  <h2 className="text-base font-bold text-slate-900">Record Installed Equipment Asset</h2>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Facility *</label>
                      <select
                        required
                        value={newEquipment.facility_id}
                        onChange={(e) => setNewEquipment({ ...newEquipment, facility_id: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                      >
                        <option value="">Select facility...</option>
                        {facilities.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.plant_code} · {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Category *</label>
                      <input
                        required
                        value={newEquipment.equipment_category}
                        onChange={(e) => setNewEquipment({ ...newEquipment, equipment_category: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Asset Name *</label>
                      <input
                        required
                        value={newEquipment.asset_name}
                        onChange={(e) => setNewEquipment({ ...newEquipment, asset_name: e.target.value })}
                        placeholder="High-Pressure Slurry Feed Pump"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Manufacturer (Factual if Known)
                      </label>
                      <input
                        value={newEquipment.manufacturer_name}
                        onChange={(e) => setNewEquipment({ ...newEquipment, manufacturer_name: e.target.value })}
                        placeholder="Optional factual make"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Save Equipment Asset
                  </button>
                </form>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-6">
                <h3 className="text-base font-bold text-slate-900">
                  Plant &amp; Facility Master ({facilities.length}) · Processes ({processes.length}) · Installed Assets ({equipment.length})
                </h3>
                <div className="mt-4 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5">Plant ID &amp; Facility</th>
                        <th className="px-3 py-2.5">Parent Company</th>
                        <th className="px-3 py-2.5">Location</th>
                        <th className="px-3 py-2.5">Products &amp; Capacity</th>
                        <th className="px-3 py-2.5">Technology &amp; Utilities</th>
                        <th className="px-3 py-2.5">Verification</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {facilities.map((f) => (
                        <tr key={f.id}>
                          <td className="px-3 py-3">
                            <p className="font-mono text-[11px] font-semibold text-amber-700 tabular-nums">
                              {f.plant_code || '—'}
                            </p>
                            <p className="font-semibold text-slate-900">{f.name}</p>
                            <p className="text-slate-500">{f.facility_type_name}</p>
                          </td>
                          <td className="px-3 py-3 text-slate-700">
                            <p className="font-medium">{f.company_name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{f.company_code}</p>
                          </td>
                          <td className="px-3 py-3 text-slate-600">
                            <p>{[f.regency_or_city, f.province].filter(Boolean).join(', ')}</p>
                            {f.latitude !== null && f.latitude !== undefined && (
                              <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                                {f.latitude.toFixed(3)}, {f.longitude?.toFixed(3)}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3 text-slate-700 max-w-xs">
                            <p className="font-medium">{f.main_products || '—'}</p>
                            <p className="font-mono text-[11px] text-slate-500">{f.capacity_summary || '—'}</p>
                          </td>
                          <td className="px-3 py-3 text-slate-600 max-w-xs">
                            <p>{f.process_technology || '—'}</p>
                            <p className="text-slate-500 line-clamp-2">{f.utilities_systems || ''}</p>
                          </td>
                          <td className="px-3 py-3">
                            <VerificationLabel status={f.verification_status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* IMPORT / EXPORT */}
          {route === 'reports-analytics' && reportsTab === 'import-export' && (
            <ImportExportPanel
              token={token}
              canWrite={canWriteResearch}
              onImported={notifyAndReload}
              onError={setBannerError}
            />
          )}

          {/* SOURCES, EVIDENCE & CLAIMS */}
          {route === 'reports-analytics' && reportsTab === 'evidence' && (
            <div className="grid gap-6 lg:grid-cols-3">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.createSource(token, newSource);
                    setNewSource({ source_url: '', publisher: '', title: '', source_type: 'Corporate Filing' });
                    await notifyAndReload('Source registered.');
                  } catch (err) {
                    setBannerError(err instanceof Error ? err.message : 'Failed to create source.');
                  }
                }}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
              >
                <h2 className="text-sm font-bold text-slate-900">1. Register Source</h2>
                <input
                  required
                  value={newSource.title}
                  onChange={(e) => setNewSource({ ...newSource, title: e.target.value })}
                  placeholder="Document / Report Title"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={newSource.publisher}
                  onChange={(e) => setNewSource({ ...newSource, publisher: e.target.value })}
                  placeholder="Publisher"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={newSource.source_url}
                  onChange={(e) => setNewSource({ ...newSource, source_url: e.target.value })}
                  placeholder="https://..."
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={newSource.source_type}
                  onChange={(e) => setNewSource({ ...newSource, source_type: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="Corporate Filing">Corporate Filing</option>
                  <option value="Annual Report">Annual Report</option>
                  <option value="Government Registry">Government Registry</option>
                  <option value="Press Release">Press Release</option>
                  <option value="Technical Paper">Technical Paper</option>
                  <option value="Industry Media">Industry Media</option>
                </select>
                <button type="submit" className="w-full rounded-md bg-slate-900 py-2 text-xs font-semibold text-white">
                  Save Source
                </button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.createEvidence(token, newEvidence);
                    setNewEvidence({ source_id: '', document_location: '', excerpt_text: '' });
                    await notifyAndReload('Evidence excerpt recorded.');
                  } catch (err) {
                    setBannerError(err instanceof Error ? err.message : 'Failed to create evidence.');
                  }
                }}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
              >
                <h2 className="text-sm font-bold text-slate-900">2. Extract Evidence Excerpt</h2>
                <select
                  required
                  value={newEvidence.source_id}
                  onChange={(e) => setNewEvidence({ ...newEvidence, source_id: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="">Select source...</option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.publisher} — {s.title}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={newEvidence.document_location}
                  onChange={(e) => setNewEvidence({ ...newEvidence, document_location: e.target.value })}
                  placeholder="Page 14, Table 3"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <textarea
                  required
                  rows={3}
                  value={newEvidence.excerpt_text}
                  onChange={(e) => setNewEvidence({ ...newEvidence, excerpt_text: e.target.value })}
                  placeholder="Verbatim excerpt from source..."
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <button type="submit" className="w-full rounded-md bg-slate-900 py-2 text-xs font-semibold text-white">
                  Save Evidence
                </button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.createClaim(token, newClaim);
                    setNewClaim({ ...newClaim, claim_value: '' });
                    await notifyAndReload('Traceable claim created and queued for review.');
                  } catch (err) {
                    setBannerError(err instanceof Error ? err.message : 'Failed to create claim.');
                  }
                }}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
              >
                <h2 className="text-sm font-bold text-slate-900">3. Submit Traceable Claim</h2>
                <select
                  required
                  value={newClaim.entity_id}
                  onChange={(e) => setNewClaim({ ...newClaim, entity_id: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="">Select company...</option>
                  {allCompaniesRef.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company_code} · {c.common_name}
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={newClaim.evidence_item_id}
                  onChange={(e) => setNewClaim({ ...newClaim, evidence_item_id: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="">Select evidence item...</option>
                  {evidence.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.source_title} ({ev.document_location})
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={newClaim.claim_field}
                  onChange={(e) => setNewClaim({ ...newClaim, claim_field: e.target.value })}
                  placeholder="Field (e.g., expansion_capacity)"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={newClaim.claim_value}
                  onChange={(e) => setNewClaim({ ...newClaim, claim_value: e.target.value })}
                  placeholder="Claimed value..."
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
                <button type="submit" className="w-full rounded-md bg-slate-900 py-2 text-xs font-semibold text-white">
                  Submit Claim for Review
                </button>
              </form>

              <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-3">
                <h3 className="text-base font-bold text-slate-900">
                  Recorded Factual Claims ({claims.length}) · Registered Sources ({sources.length})
                </h3>
                <div className="mt-4 divide-y divide-slate-100 text-xs">
                  {claims.map((cl) => (
                    <div key={cl.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {cl.claim_field}: {cl.claim_value}
                        </p>
                        <p className="text-slate-500">
                          Source: {cl.source_title} · {cl.document_location}
                        </p>
                      </div>
                      <VerificationLabel status={cl.verification_status} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* CAPEX, OPEX & OPPORTUNITIES */}
          {(route === 'investment-expansion' || route === 'opportunities') && (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-3">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api.createCapexProject(token, newCapex);
                      setNewCapex({
                        company_id: '',
                        facility_id: '',
                        project_name: '',
                        project_type: 'Expansion',
                        project_stage: 'Feasibility',
                        estimated_value_usd: '',
                        technical_scope: '',
                      });
                      await notifyAndReload('CAPEX project recorded and queued for verification.');
                    } catch (err) {
                      setBannerError(err instanceof Error ? err.message : 'Failed to create CAPEX project.');
                    }
                  }}
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
                >
                  <h2 className="text-sm font-bold text-slate-900">Add CAPEX Project</h2>
                  <select
                    required
                    value={newCapex.company_id}
                    onChange={(e) => setNewCapex({ ...newCapex, company_id: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Select company...</option>
                    {allCompaniesRef.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_code} · {c.common_name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    value={newCapex.project_name}
                    onChange={(e) => setNewCapex({ ...newCapex, project_name: e.target.value })}
                    placeholder="Project Name"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={newCapex.project_type}
                      onChange={(e) => setNewCapex({ ...newCapex, project_type: e.target.value })}
                      className="rounded-md border border-slate-300 px-2 py-2 text-xs"
                    >
                      <option value="Greenfield">Greenfield</option>
                      <option value="Expansion">Expansion</option>
                      <option value="Modernization">Modernization</option>
                      <option value="Retrofit">Retrofit</option>
                      <option value="Decarbonization">Decarbonization</option>
                    </select>
                    <select
                      value={newCapex.project_stage}
                      onChange={(e) => setNewCapex({ ...newCapex, project_stage: e.target.value })}
                      className="rounded-md border border-slate-300 px-2 py-2 text-xs"
                    >
                      <option value="Announced">Announced</option>
                      <option value="Feasibility">Feasibility</option>
                      <option value="EPC Tender">EPC Tender</option>
                      <option value="Construction">Construction</option>
                    </select>
                  </div>
                  <input
                    type="number"
                    min="0"
                    value={newCapex.estimated_value_usd}
                    onChange={(e) => setNewCapex({ ...newCapex, estimated_value_usd: e.target.value })}
                    placeholder="Est. Value (USD)"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button type="submit" className="w-full rounded-md bg-slate-900 py-2 text-xs font-semibold text-white">
                    Save CAPEX Project
                  </button>
                </form>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api.createOpexNeed(token, newOpex);
                      setNewOpex({
                        company_id: '',
                        facility_id: '',
                        need_title: '',
                        need_category: 'Maintenance & Spare Parts',
                        recurrence: 'Recurring',
                        technical_details: '',
                      });
                      await notifyAndReload('OPEX requirement recorded.');
                    } catch (err) {
                      setBannerError(err instanceof Error ? err.message : 'Failed to create OPEX need.');
                    }
                  }}
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
                >
                  <h2 className="text-sm font-bold text-slate-900">Add OPEX Requirement</h2>
                  <select
                    required
                    value={newOpex.company_id}
                    onChange={(e) => setNewOpex({ ...newOpex, company_id: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Select company...</option>
                    {allCompaniesRef.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_code} · {c.common_name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    value={newOpex.need_title}
                    onChange={(e) => setNewOpex({ ...newOpex, need_title: e.target.value })}
                    placeholder="Operational Need Title"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <select
                    value={newOpex.need_category}
                    onChange={(e) => setNewOpex({ ...newOpex, need_category: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="Maintenance & Spare Parts">Maintenance &amp; Spare Parts</option>
                    <option value="Consumables & Chemicals">Consumables &amp; Chemicals</option>
                    <option value="Reliability & Monitoring">Reliability &amp; Monitoring</option>
                    <option value="Water & Effluent Operations">Water &amp; Effluent Operations</option>
                    <option value="Turnaround Support">Turnaround Support</option>
                  </select>
                  <button type="submit" className="w-full rounded-md bg-slate-900 py-2 text-xs font-semibold text-white">
                    Save OPEX Need
                  </button>
                </form>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api.createOpportunity(token, newOpp);
                      setNewOpp({
                        company_id: '',
                        facility_id: '',
                        title: '',
                        opportunity_stage: 'Identified',
                        estimated_value_usd: '',
                        qualification_notes: '',
                      });
                      await notifyAndReload('Business opportunity added to pipeline.');
                    } catch (err) {
                      setBannerError(err instanceof Error ? err.message : 'Failed to create opportunity.');
                    }
                  }}
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
                >
                  <h2 className="text-sm font-bold text-slate-900">Add Opportunity</h2>
                  <select
                    required
                    value={newOpp.company_id}
                    onChange={(e) => setNewOpp({ ...newOpp, company_id: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Select company...</option>
                    {allCompaniesRef.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_code} · {c.common_name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    value={newOpp.title}
                    onChange={(e) => setNewOpp({ ...newOpp, title: e.target.value })}
                    placeholder="Opportunity Title"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min="0"
                    value={newOpp.estimated_value_usd}
                    onChange={(e) => setNewOpp({ ...newOpp, estimated_value_usd: e.target.value })}
                    placeholder="Est. Deal Value (USD)"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button type="submit" className="w-full rounded-md bg-slate-900 py-2 text-xs font-semibold text-white">
                    Save Opportunity
                  </button>
                </form>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-6">
                  <h3 className="text-sm font-bold text-slate-900">CAPEX Projects ({capex.length})</h3>
                  <div className="mt-3 divide-y divide-slate-100 text-xs">
                    {capex.map((cp) => (
                      <div key={cp.id} className="flex items-center justify-between gap-4 py-3">
                        <div>
                          <p className="font-semibold text-slate-900">{cp.project_name}</p>
                          <p className="text-slate-500">
                            {cp.company_name} · {cp.project_stage}
                            {cp.estimated_value_usd ? ` · $${cp.estimated_value_usd.toLocaleString()}` : ''}
                          </p>
                        </div>
                        <VerificationLabel status={cp.verification_status} />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-6">
                  <h3 className="text-sm font-bold text-slate-900">
                    OPEX Needs ({opex.length}) &amp; Opportunities ({opportunities.length})
                  </h3>
                  <div className="mt-3 divide-y divide-slate-100 text-xs">
                    {opex.map((o) => (
                      <div key={o.id} className="flex items-center justify-between gap-4 py-3">
                        <div>
                          <p className="font-semibold text-slate-900">OPEX · {o.need_title}</p>
                          <p className="text-slate-500">
                            {o.company_name} · {o.need_category}
                          </p>
                        </div>
                        <VerificationLabel status={o.verification_status} />
                      </div>
                    ))}
                    {opportunities.map((opp) => (
                      <div key={opp.id} className="flex items-center justify-between gap-4 py-3">
                        <div>
                          <p className="font-semibold text-slate-900">OPP · {opp.title}</p>
                          <p className="text-slate-500">
                            {opp.company_name} · {opp.opportunity_stage}
                            {opp.estimated_value_usd ? ` · $${opp.estimated_value_usd.toLocaleString()}` : ''}
                          </p>
                        </div>
                        <VerificationLabel status={opp.verification_status} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* HUMAN VERIFICATION REVIEW QUEUE */}
          {route === 'reports-analytics' && reportsTab === 'review' && (
            <div className="rounded-lg border border-slate-200 bg-white p-6">
              <h2 className="text-base font-bold text-slate-900">Human Verification Queue</h2>
              <p className="mt-1 text-xs text-slate-500">
                Only authorized reviewers (`reviewer`, `lead_researcher`, `admin`) can promote
                candidates to Verified or approve public release.
              </p>

              {!['admin', 'lead_researcher', 'reviewer'].includes(user.role) ? (
                <p className="mt-6 text-sm text-amber-800">
                  Your current role ({user.role}) does not have review approval permission.
                </p>
              ) : reviewQueue.length === 0 ? (
                <p className="mt-6 text-sm text-slate-500">Review queue is empty.</p>
              ) : (
                <div className="mt-5 divide-y divide-slate-200">
                  {reviewQueue.map((item) => (
                    <div key={item.id} className="py-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{item.review_reason}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Entity: <span className="font-mono">{item.entity_type}</span> · Priority{' '}
                            <span className="font-mono">{item.priority}</span> · Queue Status:{' '}
                            <span className="font-semibold text-slate-800">{item.status}</span>
                          </p>
                          {item.claim_value && (
                            <p className="mt-1 text-xs text-slate-700">
                              Claim ({item.claim_field}): {item.claim_value}
                            </p>
                          )}
                        </div>
                      </div>

                      {item.status === 'Pending' ? (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            value={reviewNotes[item.id] || ''}
                            onChange={(e) =>
                              setReviewNotes({ ...reviewNotes, [item.id]: e.target.value })
                            }
                            placeholder="Reviewer verification notes (required)..."
                            className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                          />
                          {!item.claim_id && (
                            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 whitespace-nowrap">
                              <input
                                type="checkbox"
                                checked={Boolean(reviewPublic[item.id])}
                                onChange={(e) =>
                                  setReviewPublic({ ...reviewPublic, [item.id]: e.target.checked })
                                }
                              />
                              Approve Public
                            </label>
                          )}
                          <div className="flex items-center gap-2">
                            {(['Approved', 'Flagged Conflicting', 'Mark Outdated', 'Rejected'] as const).map(
                              (decision) => (
                                <button
                                  key={decision}
                                  type="button"
                                  onClick={async () => {
                                    setBannerError(null);
                                    try {
                                      await api.decideReviewItem(token, item.id, {
                                        decision,
                                        decision_notes:
                                          reviewNotes[item.id]?.trim() ||
                                          `Reviewed as ${decision} by ${user.full_name}`,
                                        approve_public: Boolean(reviewPublic[item.id]),
                                      });
                                      await notifyAndReload(`Review item marked as ${decision}.`);
                                    } catch (err) {
                                      setBannerError(
                                        err instanceof Error ? err.message : 'Review action failed.'
                                      );
                                    }
                                  }}
                                  className={`rounded px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                                    decision === 'Approved'
                                      ? 'bg-emerald-700 text-white hover:bg-emerald-600'
                                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  {decision}
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500">
                          Decision Notes: {item.decision_notes || '—'}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* AUDIT LOGS */}
          {route === 'reports-analytics' && reportsTab === 'audit' && (
            <div className="rounded-lg border border-slate-200 bg-white p-6">
              <h2 className="text-base font-bold text-slate-900">Immutable Audit Log</h2>
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5">Time</th>
                      <th className="px-3 py-2.5">User</th>
                      <th className="px-3 py-2.5">Action</th>
                      <th className="px-3 py-2.5">Table</th>
                      <th className="px-3 py-2.5">Reason / Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-3 py-2.5 font-mono text-slate-500 tabular-nums">
                          {log.created_at.slice(0, 19)}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{log.actor_email || 'System'}</td>
                        <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">{log.action}</td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {log.schema_name}.{log.table_name}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{log.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {/* EPC CONTRACTORS & ENGINEERING INTELLIGENCE */}
          {route === 'industry-intelligence' && industryTab === 'epc' && (
            <EpcModule
              token={token}
              markets={markets}
              allCompanies={allCompaniesRef}
              canWriteResearch={canWriteResearch}
              canWriteBd={canWriteBd}
              onNotify={notifyAndReload}
              onError={(msg) => setBannerError(msg)}
            />
          )}
      </div>

      <GlobalAiAssistant
        token={token}
        activeRoute={route}
        selectedCompany={route === 'explore-map' ? selectedMapCompany : null}
        canWriteCrm={canWriteBd}
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        activeTab={assistantTab}
        onTabChange={setAssistantTab}
        crmAlerts={crmAlerts}
        alertsLoading={alertsLoading}
        onRefreshAlerts={() => void refreshCrmAlerts(token)}
        onNavigateRoute={(target) => {
          if (target === 'industry-intelligence') {
            setIndustryTab('epc');
          }
          setRoute(target);
          setBannerNotice(null);
          setBannerError(null);
        }}
        onApplyMapCommand={(cmd) => {
          setMapCommand({ seq: Date.now(), command: cmd });
          setRoute('explore-map');
        }}
        onActionApproved={(msg) => {
          void notifyAndReload(msg);
          void refreshCrmAlerts(token);
        }}
      />
    </AppShell>
  );
}
