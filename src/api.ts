export type VerificationStatus =
  | 'Verified'
  | 'Indicated'
  | 'To Verify'
  | 'Outdated'
  | 'Conflicting';

export type UserRole =
  | 'admin'
  | 'lead_researcher'
  | 'researcher'
  | 'reviewer'
  | 'sales_manager'
  | 'viewer';

export interface WorkspaceUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
}

export interface Subsector {
  id: string;
  code: string;
  name: string;
  slug: string;
}

export interface MarketCategory {
  id: string;
  code: string;
  name: string;
  slug: string;
  description: string;
  display_order: number;
  subsectors: Subsector[];
}

export interface CompanyMarketLink {
  id: string;
  company_id: string;
  market_category_id: string;
  subsector_id?: string | null;
  is_primary: number;
  market_code: string;
  market_name: string;
  subsector_code?: string | null;
  subsector_name?: string | null;
}

export interface CompanySourceRef {
  id: string;
  title: string;
  publisher: string;
  source_url: string;
  source_type: string;
  publication_date?: string | null;
  research_date?: string | null;
}

export interface CompanyRecord {
  id: string;
  company_code?: string | null;
  legal_name: string;
  common_name: string;
  slug: string;
  previous_names?: string | null;
  parent_company_id?: string | null;
  corporate_group_name?: string | null;
  entity_role?: string | null;
  ownership_type?: string | null;
  country_of_origin?: string | null;
  business_classification?: string | null;
  main_commodities?: string | null;
  business_activities?: string | null;
  headquarters_province?: string | null;
  headquarters_city?: string | null;
  website_url?: string | null;
  overview_summary?: string | null;
  operating_status: string;
  verification_status: VerificationStatus;
  is_public_approved?: number;
  analyst_notes?: string | null;
  research_date?: string | null;
  updated_at?: string;
  market_links?: CompanyMarketLink[];
  facility_count?: number;
  sources?: CompanySourceRef[];
  completeness_score?: number;
  missing_fields?: string[];
}

export interface CompanyAliasRecord {
  id: string;
  company_id: string;
  alias_name: string;
  alias_type: string;
}

export interface CorporateRelationshipRecord {
  id: string;
  parent_company_id: string;
  child_company_id: string;
  relationship_type: string;
  ownership_pct?: number | null;
  notes?: string | null;
  verification_status: VerificationStatus;
  parent_code?: string | null;
  parent_name?: string;
  parent_legal_name?: string;
  child_code?: string | null;
  child_name?: string;
  child_legal_name?: string;
  related_company_code?: string | null;
  related_company_name?: string;
  related_legal_name?: string;
}

export interface FacilityRecord {
  id: string;
  plant_code?: string | null;
  company_id: string;
  company_code?: string | null;
  company_name: string;
  operator_company_id?: string | null;
  facility_type_id: string;
  facility_type_name: string;
  name: string;
  slug: string;
  province: string;
  regency_or_city?: string | null;
  full_address?: string | null;
  industrial_estate?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  main_products?: string | null;
  capacity_summary?: string | null;
  installed_lines?: string | null;
  process_technology?: string | null;
  utilities_systems?: string | null;
  operating_status: string;
  overview_summary?: string | null;
  technical_notes?: string | null;
  analyst_notes?: string | null;
  research_date?: string | null;
  verification_status: VerificationStatus;
  is_public_approved?: number;
}

export interface CompanyDetailRecord extends CompanyRecord {
  aliases: CompanyAliasRecord[];
  parent_relationships: CorporateRelationshipRecord[];
  child_relationships: CorporateRelationshipRecord[];
  facilities: FacilityRecord[];
  capex_projects: CapexProjectRecord[];
  opex_needs: OpexNeedRecord[];
  opportunities: OpportunityRecord[];
}

export interface DashboardMetrics {
  total_companies: number;
  total_facilities: number;
  operational_facilities: number;
  non_operational_facilities: number;
  corporate_groups_count: number;
  corporate_relationships_count: number;
  subsidiary_companies_count: number;
  verification_breakdown: Record<string, number>;
  average_completeness: number;
  incomplete_companies: Array<{
    id: string;
    company_code: string | null;
    common_name: string;
    completeness_score: number;
    missing_fields: string[];
  }>;
  by_category: Array<{
    id: string;
    code: string;
    name: string;
    company_count: number;
    facility_count: number;
  }>;
  by_province: Array<{
    province: string;
    facility_count: number;
    company_count: number;
  }>;
  pending_reviews: number;
}

export interface PublicStats {
  public_companies: number;
  public_facilities: number;
  provinces_covered: number;
  by_category: Array<{
    id: string;
    code: string;
    name: string;
    company_count: number;
  }>;
}

export interface DuplicateCheckResult {
  normalized_name: string;
  is_duplicate: boolean;
  matches: Array<{
    id: string;
    company_code: string | null;
    legal_name: string;
    common_name: string;
    match_reason: string;
  }>;
}

export interface ImportResult {
  created: number;
  duplicates_skipped: number;
  errors: number;
  details: Array<{
    row: number;
    name: string;
    status: 'created' | 'duplicate' | 'error';
    message: string;
  }>;
}

export interface PublishedInsight {
  id: string;
  title: string;
  slug: string;
  executive_summary: string;
  body_markdown: string;
  published_at: string;
  market_code?: string | null;
  market_name?: string | null;
}

export interface FacilityType {
  id: string;
  code: string;
  name: string;
}

export interface ProcessRecord {
  id: string;
  facility_id: string;
  facility_name?: string;
  process_name: string;
  process_category?: string | null;
  description?: string | null;
  throughput_notes?: string | null;
  verification_status: VerificationStatus;
}

export interface EquipmentAssetRecord {
  id: string;
  facility_id: string;
  facility_name?: string;
  asset_name: string;
  equipment_category: string;
  manufacturer_name?: string | null;
  model_or_spec?: string | null;
  quantity?: number | null;
  capacity_rating?: string | null;
  condition_status?: string | null;
  verification_status: VerificationStatus;
}

export interface SourceRecord {
  id: string;
  source_url: string;
  publisher: string;
  title: string;
  source_type: string;
  publication_date?: string | null;
  accessed_at: string;
}

export interface EvidenceRecord {
  id: string;
  source_id: string;
  source_title?: string;
  publisher?: string;
  document_location: string;
  excerpt_text: string;
  captured_at: string;
}

export interface ClaimRecord {
  id: string;
  entity_type: string;
  entity_id: string;
  claim_field: string;
  claim_value: string;
  evidence_item_id: string;
  source_title?: string;
  document_location?: string;
  verification_status: VerificationStatus;
  is_ai_candidate: number;
}

export interface CapexProjectRecord {
  id: string;
  company_id: string;
  company_name?: string;
  facility_id?: string | null;
  facility_name?: string | null;
  project_name: string;
  project_type: string;
  project_stage: string;
  estimated_value_usd?: number | null;
  target_completion?: string | null;
  technical_scope?: string | null;
  verification_status: VerificationStatus;
  is_public_approved?: number;
}

export interface OpexNeedRecord {
  id: string;
  company_id: string;
  company_name?: string;
  facility_id?: string | null;
  facility_name?: string | null;
  need_title: string;
  need_category: string;
  recurrence: string;
  technical_details?: string | null;
  verification_status: VerificationStatus;
}

export interface OpportunityRecord {
  id: string;
  company_id: string;
  company_name?: string;
  facility_id?: string | null;
  facility_name?: string | null;
  title: string;
  opportunity_stage: string;
  estimated_value_usd?: number | null;
  qualification_notes?: string | null;
  verification_status: VerificationStatus;
}

export interface ResearchJobRecord {
  id: string;
  job_type: string;
  target_query: string;
  status: string;
  agent_summary?: string | null;
  error_message?: string | null;
  created_at: string;
}

export interface ReviewQueueItem {
  id: string;
  entity_type: string;
  entity_id: string;
  claim_id?: string | null;
  claim_field?: string | null;
  claim_value?: string | null;
  is_ai_candidate?: number | null;
  review_reason: string;
  priority: number;
  status: string;
  decision_notes?: string | null;
  decided_at?: string | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  actor_email?: string | null;
  actor_name?: string | null;
  action: string;
  schema_name: string;
  table_name: string;
  record_id?: string | null;
  reason?: string | null;
  created_at: string;
}

export type ContractorTier = 'Tier A' | 'Tier B' | 'Tier C';

export interface EpcContractorCategory {
  id: string;
  code: string;
  name: string;
  market_category_id?: string | null;
  description: string;
  sub_specialties: string;
  display_order: number;
}

export interface EpcCapabilityDefinition {
  id: string;
  code: string;
  name: string;
  phase_group: 'Engineering & Studies' | 'Procurement & Construction' | 'Commissioning & Lifecycle';
  display_order: number;
}

export interface EpcContractorCategoryLink {
  company_id: string;
  epc_category_id: string;
  is_primary: number;
  specialties?: string | null;
  category_code: string;
  category_name: string;
  market_category_id?: string | null;
}

export interface EpcContractorCapabilitySummary {
  company_id: string;
  capability_id: string;
  capability_code: string;
  capability_name: string;
  phase_group: string;
}

export interface EpcContractorRecord {
  id: string;
  company_code?: string | null;
  legal_name: string;
  common_name: string;
  corporate_group_name?: string | null;
  parent_company_id?: string | null;
  ownership_type?: string | null;
  country_of_origin?: string | null;
  headquarters_province?: string | null;
  headquarters_city?: string | null;
  website_url?: string | null;
  overview_summary?: string | null;
  epc_profile_id: string;
  contractor_role: string;
  contractor_tier: ContractorTier;
  tier_rationale: string;
  tier_assessment_date: string;
  indonesian_legal_entity: string;
  indonesia_office_presence: string;
  epc_capabilities_summary?: string | null;
  engineering_capabilities?: string | null;
  construction_capabilities?: string | null;
  procurement_capabilities?: string | null;
  commissioning_capabilities?: string | null;
  maintenance_capabilities?: string | null;
  international_references?: string | null;
  main_clients?: string | null;
  bd_contacts?: string | null;
  verification_status: VerificationStatus;
  analyst_notes?: string | null;
  last_updated: string;
  epc_categories: EpcContractorCategoryLink[];
  capabilities: EpcContractorCapabilitySummary[];
  project_count: number;
  bd_opp_count: number;
}

export interface EpcProjectReference {
  id: string;
  project_code: string;
  contractor_company_id: string;
  contractor_code?: string | null;
  contractor_name?: string;
  contractor_tier?: ContractorTier | null;
  owner_company_id?: string | null;
  owner_company_code?: string | null;
  owner_company_name?: string | null;
  owner_name_text?: string | null;
  project_name: string;
  market_category_id: string;
  market_code?: string;
  market_name?: string;
  epc_category_id?: string | null;
  epc_category_code?: string | null;
  epc_category_name?: string | null;
  project_subsector?: string | null;
  project_location: string;
  project_scope: string;
  contract_type: 'EPC' | 'EPCM' | 'EPCC' | 'Construction' | 'Engineering' | 'Package' | 'Maintenance';
  project_value_disclosed?: string | null;
  announcement_date?: string | null;
  execution_period?: string | null;
  project_status: 'Active' | 'Completed' | 'Awarded' | 'Under Construction' | 'Planned' | 'Historical';
  contractor_role: string;
  source_url: string;
  source_publication_date?: string | null;
  verification_status: VerificationStatus;
}

export interface EpcBdOpportunity {
  id: string;
  contractor_company_id: string;
  contractor_code?: string | null;
  contractor_name?: string;
  contractor_tier?: ContractorTier | null;
  project_reference_id?: string | null;
  project_code?: string | null;
  project_name?: string | null;
  project_status?: string | null;
  owner_company_id?: string | null;
  owner_company_code?: string | null;
  owner_company_name?: string | null;
  ita_engagement_role: string;
  potential_ita_solution: string;
  opportunity_stage: string;
  estimated_value_usd?: number | null;
  key_stakeholder?: string | null;
  engagement_history?: string | null;
  next_action: string;
  probability_pct?: number | null;
  expected_closing_date?: string | null;
  source_reference?: string | null;
  analyst_notes?: string | null;
  verification_status: VerificationStatus;
}

export interface EpcContractorDetail extends EpcContractorRecord {
  epc_verification_status: VerificationStatus;
  epc_analyst_notes?: string | null;
  epc_last_updated: string;
  capability_matrix: Array<{
    id: string;
    code: string;
    name: string;
    phase_group: string;
    display_order: number;
    is_documented: number;
    evidence_notes?: string | null;
    verification_status?: VerificationStatus | null;
  }>;
  projects: EpcProjectReference[];
  bd_opportunities: EpcBdOpportunity[];
  parent_relationships: CorporateRelationshipRecord[];
  sources: CompanySourceRef[];
}

export interface EpcDashboardMetrics {
  total_contractors: number;
  tier_distribution: Record<string, number>;
  verification_breakdown: Record<string, number>;
  by_category: Array<{
    id: string;
    code: string;
    name: string;
    market_category_id?: string | null;
    contractor_count: number;
    project_count: number;
  }>;
  by_country: Array<{
    country_of_origin: string;
    contractor_count: number;
  }>;
  by_capability: Array<{
    id: string;
    code: string;
    name: string;
    phase_group: string;
    contractor_count: number;
  }>;
  project_stats: {
    total: number;
    active_count: number;
    completed_count: number;
    by_contract_type: Array<{ contract_type: string; count: number }>;
    top_contractors: Array<{
      company_id: string;
      company_code: string | null;
      common_name: string;
      contractor_tier: ContractorTier;
      project_count: number;
    }>;
  };
  bd_stats: {
    total_opportunities: number;
    contractors_with_bd_opps: number;
    by_stage: Array<{ stage: string; count: number }>;
  };
  priority_tier_a_pipeline: Array<{
    company_id: string;
    company_code: string | null;
    common_name: string;
    legal_name: string;
    country_of_origin: string | null;
    contractor_role: string;
    verification_status: VerificationStatus;
    project_count: number;
    bd_opp_count: number;
  }>;
}

function buildQuery(params?: Record<string, string | undefined>): string {
  if (!params) return '';
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v && v.trim()) qs.set(k, v.trim());
  });
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : '';
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed (HTTP ${res.status})`;
    try {
      const data = await res.json();
      if (data?.error?.message) msg = data.error.message;
    } catch {
      // keep fallback
    }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

function authHeader(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export const api = {
  login: (email: string, password: string) =>
    apiRequest<{ access_token: string; user: WorkspaceUser }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: (token: string) =>
    apiRequest<{ user: WorkspaceUser }>('/api/v1/auth/me', { headers: authHeader(token) }),

  // Public
  getPublicMarkets: () => apiRequest<MarketCategory[]>('/api/v1/public/markets'),
  getPublicStats: () => apiRequest<PublicStats>('/api/v1/public/stats'),
  getPublicCompanies: (filters?: { search?: string; market_category_id?: string; province?: string }) =>
    apiRequest<CompanyRecord[]>(`/api/v1/public/companies${buildQuery(filters)}`),
  getPublicFacilities: (filters?: {
    search?: string;
    province?: string;
    facility_type_id?: string;
    market_category_id?: string;
  }) => apiRequest<FacilityRecord[]>(`/api/v1/public/facilities${buildQuery(filters)}`),
  getPublicInsights: () => apiRequest<PublishedInsight[]>('/api/v1/public/insights'),

  // Workspace Dashboard & Analytics
  getDashboardMetrics: (token: string) =>
    apiRequest<DashboardMetrics>('/api/v1/workspace/dashboard-metrics', { headers: authHeader(token) }),

  // Companies
  getCompanies: (token: string, filters?: Record<string, string | undefined>) =>
    apiRequest<CompanyRecord[]>(`/api/v1/workspace/companies${buildQuery(filters)}`, {
      headers: authHeader(token),
    }),
  getCompanyDetail: (token: string, id: string) =>
    apiRequest<CompanyDetailRecord>(`/api/v1/workspace/companies/${id}`, { headers: authHeader(token) }),
  checkDuplicateCompany: (
    token: string,
    payload: { legal_name?: string; common_name?: string; previous_names?: string }
  ) =>
    apiRequest<DuplicateCheckResult>('/api/v1/workspace/companies/check-duplicate', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  createCompany: (token: string, payload: Record<string, unknown>) =>
    apiRequest<CompanyRecord>('/api/v1/workspace/companies', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  updateCompany: (token: string, id: string, payload: Record<string, unknown>) =>
    apiRequest<CompanyRecord>(`/api/v1/workspace/companies/${id}`, {
      method: 'PATCH',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  addCompanyMarketLink: (
    token: string,
    id: string,
    payload: { market_category_id: string; subsector_id?: string; is_primary?: boolean }
  ) =>
    apiRequest<{ ok: boolean }>(`/api/v1/workspace/companies/${id}/market-links`, {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  addCompanyAlias: (token: string, id: string, payload: { alias_name: string; alias_type?: string }) =>
    apiRequest<{ ok: boolean }>(`/api/v1/workspace/companies/${id}/aliases`, {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  archiveCompany: (token: string, id: string) =>
    apiRequest<void>(`/api/v1/workspace/companies/${id}`, {
      method: 'DELETE',
      headers: authHeader(token),
    }),

  // Corporate Relationships
  getCorporateRelationships: (token: string) =>
    apiRequest<CorporateRelationshipRecord[]>('/api/v1/workspace/corporate-relationships', {
      headers: authHeader(token),
    }),
  createCorporateRelationship: (token: string, payload: Record<string, unknown>) =>
    apiRequest<{ id: string; ok: boolean }>('/api/v1/workspace/corporate-relationships', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  deleteCorporateRelationship: (token: string, id: string) =>
    apiRequest<void>(`/api/v1/workspace/corporate-relationships/${id}`, {
      method: 'DELETE',
      headers: authHeader(token),
    }),

  // Facilities
  getFacilityTypes: (token: string) =>
    apiRequest<FacilityType[]>('/api/v1/workspace/facility-types', { headers: authHeader(token) }),
  getFacilities: (token: string, filters?: Record<string, string | undefined>) =>
    apiRequest<FacilityRecord[]>(`/api/v1/workspace/facilities${buildQuery(filters)}`, {
      headers: authHeader(token),
    }),
  createFacility: (token: string, payload: Record<string, unknown>) =>
    apiRequest<FacilityRecord>('/api/v1/workspace/facilities', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  updateFacility: (token: string, id: string, payload: Record<string, unknown>) =>
    apiRequest<FacilityRecord>(`/api/v1/workspace/facilities/${id}`, {
      method: 'PATCH',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  // Import / Export
  downloadExport: async (
    token: string,
    scope: 'companies' | 'facilities' | 'epc_contractors' | 'epc_projects',
    format: 'csv' | 'json'
  ) => {
    const res = await fetch(`/api/v1/workspace/export?scope=${scope}&format=${format}`, {
      headers: authHeader(token),
    });
    if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
    const text = await res.text();
    const mime = format === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;';
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ita-indonesia-${scope.replace(/_/g, '-')}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  importDatabase: (
    token: string,
    payload: { scope: 'companies' | 'facilities'; format: 'csv' | 'json'; payload: string }
  ) =>
    apiRequest<ImportResult>('/api/v1/workspace/import', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getProcesses: (token: string) =>
    apiRequest<ProcessRecord[]>('/api/v1/workspace/processes', { headers: authHeader(token) }),
  createProcess: (token: string, payload: Record<string, unknown>) =>
    apiRequest<ProcessRecord>('/api/v1/workspace/processes', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getEquipment: (token: string) =>
    apiRequest<EquipmentAssetRecord[]>('/api/v1/workspace/equipment-assets', {
      headers: authHeader(token),
    }),
  createEquipment: (token: string, payload: Record<string, unknown>) =>
    apiRequest<EquipmentAssetRecord>('/api/v1/workspace/equipment-assets', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getSources: (token: string) =>
    apiRequest<SourceRecord[]>('/api/v1/workspace/sources', { headers: authHeader(token) }),
  createSource: (token: string, payload: Record<string, unknown>) =>
    apiRequest<SourceRecord>('/api/v1/workspace/sources', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getEvidence: (token: string) =>
    apiRequest<EvidenceRecord[]>('/api/v1/workspace/evidence', { headers: authHeader(token) }),
  createEvidence: (token: string, payload: Record<string, unknown>) =>
    apiRequest<EvidenceRecord>('/api/v1/workspace/evidence', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getClaims: (token: string) =>
    apiRequest<ClaimRecord[]>('/api/v1/workspace/claims', { headers: authHeader(token) }),
  createClaim: (token: string, payload: Record<string, unknown>) =>
    apiRequest<ClaimRecord>('/api/v1/workspace/claims', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getCapexProjects: (token: string) =>
    apiRequest<CapexProjectRecord[]>('/api/v1/intelligence/capex-projects', {
      headers: authHeader(token),
    }),
  createCapexProject: (token: string, payload: Record<string, unknown>) =>
    apiRequest<CapexProjectRecord>('/api/v1/intelligence/capex-projects', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getOpexNeeds: (token: string) =>
    apiRequest<OpexNeedRecord[]>('/api/v1/intelligence/opex-needs', {
      headers: authHeader(token),
    }),
  createOpexNeed: (token: string, payload: Record<string, unknown>) =>
    apiRequest<OpexNeedRecord>('/api/v1/intelligence/opex-needs', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getOpportunities: (token: string) =>
    apiRequest<OpportunityRecord[]>('/api/v1/intelligence/opportunities', {
      headers: authHeader(token),
    }),
  createOpportunity: (token: string, payload: Record<string, unknown>) =>
    apiRequest<OpportunityRecord>('/api/v1/intelligence/opportunities', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getResearchJobs: (token: string) =>
    apiRequest<ResearchJobRecord[]>('/api/v1/research/jobs', { headers: authHeader(token) }),
  createResearchJob: (token: string, payload: { job_type: string; target_query: string }) =>
    apiRequest<ResearchJobRecord>('/api/v1/research/jobs', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getReviewQueue: (token: string) =>
    apiRequest<ReviewQueueItem[]>('/api/v1/review/queue', { headers: authHeader(token) }),
  decideReviewItem: (
    token: string,
    id: string,
    payload: { decision: string; decision_notes: string; approve_public: boolean }
  ) =>
    apiRequest<ReviewQueueItem>(`/api/v1/review/queue/${id}/decide`, {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),

  getAuditLogs: (token: string) =>
    apiRequest<AuditLogRecord[]>('/api/v1/workspace/audit-logs', { headers: authHeader(token) }),

  // EPC Contractors & Engineering Intelligence
  getEpcTaxonomy: (token: string) =>
    apiRequest<{ categories: EpcContractorCategory[]; capabilities: EpcCapabilityDefinition[] }>(
      '/api/v1/epc/taxonomy',
      { headers: authHeader(token) }
    ),
  getEpcDashboard: (token: string) =>
    apiRequest<EpcDashboardMetrics>('/api/v1/epc/dashboard', { headers: authHeader(token) }),
  getEpcContractors: (token: string, filters?: Record<string, string | undefined>) =>
    apiRequest<EpcContractorRecord[]>(`/api/v1/epc/contractors${buildQuery(filters)}`, {
      headers: authHeader(token),
    }),
  getEpcContractorDetail: (token: string, companyId: string) =>
    apiRequest<EpcContractorDetail>(`/api/v1/epc/contractors/${companyId}`, {
      headers: authHeader(token),
    }),
  registerEpcContractor: (token: string, payload: Record<string, unknown>) =>
    apiRequest<{ company_id: string; epc_profile_id: string }>('/api/v1/epc/contractors', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  updateEpcContractor: (token: string, companyId: string, payload: Record<string, unknown>) =>
    apiRequest<{ ok: boolean }>(`/api/v1/epc/contractors/${companyId}`, {
      method: 'PATCH',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  getEpcProjects: (token: string, filters?: Record<string, string | undefined>) =>
    apiRequest<EpcProjectReference[]>(`/api/v1/epc/projects${buildQuery(filters)}`, {
      headers: authHeader(token),
    }),
  createEpcProject: (token: string, payload: Record<string, unknown>) =>
    apiRequest<EpcProjectReference>('/api/v1/epc/projects', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  getEpcBdOpportunities: (token: string, filters?: Record<string, string | undefined>) =>
    apiRequest<EpcBdOpportunity[]>(`/api/v1/epc/bd-opportunities${buildQuery(filters)}`, {
      headers: authHeader(token),
    }),
  createEpcBdOpportunity: (token: string, payload: Record<string, unknown>) =>
    apiRequest<EpcBdOpportunity>('/api/v1/epc/bd-opportunities', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  updateEpcBdOpportunity: (token: string, id: string, payload: Record<string, unknown>) =>
    apiRequest<EpcBdOpportunity>(`/api/v1/epc/bd-opportunities/${id}`, {
      method: 'PATCH',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  getAdminUsers: (token: string) =>
    apiRequest<
      Array<{
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: number;
        created_at: string;
        updated_at: string;
      }>
    >('/api/v1/admin/users', {
      headers: authHeader(token),
    }),
  getMapFeatures: (token: string) =>
    apiRequest<MapFeatureCollection>('/api/v1/workspace/map-features', {
      headers: authHeader(token),
    }),
  // Tenant-Private CRM (Stage 5)
  getCrmSummary: (token: string) =>
    apiRequest<CrmSummary>('/api/v1/crm/summary', { headers: authHeader(token) }),
  getCrmCompanySnapshot: (token: string, companyId: string) =>
    apiRequest<CrmCompanySnapshot>(`/api/v1/crm/company/${companyId}`, {
      headers: authHeader(token),
    }),
  getCrmAccounts: (token: string, filters?: Record<string, string | undefined>) =>
    apiRequest<CrmAccountRecord[]>(`/api/v1/crm/accounts${buildQuery(filters)}`, {
      headers: authHeader(token),
    }),
  upsertCrmAccount: (token: string, companyId: string, payload: Record<string, unknown>) =>
    apiRequest<CrmAccountRecord>(`/api/v1/crm/accounts/${companyId}`, {
      method: 'PUT',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  removeCrmAccount: (token: string, companyId: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/crm/accounts/${companyId}`, {
      method: 'DELETE',
      headers: authHeader(token),
    }),
  getCrmContacts: (token: string, filters?: Record<string, string | undefined>) =>
    apiRequest<CrmContactRecord[]>(`/api/v1/crm/contacts${buildQuery(filters)}`, {
      headers: authHeader(token),
    }),
  createCrmContact: (token: string, payload: Record<string, unknown>) =>
    apiRequest<CrmContactRecord>('/api/v1/crm/contacts', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  deleteCrmContact: (token: string, id: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/crm/contacts/${id}`, {
      method: 'DELETE',
      headers: authHeader(token),
    }),
  getCrmActivities: (token: string, filters?: Record<string, string | undefined>) =>
    apiRequest<CrmActivityRecord[]>(`/api/v1/crm/activities${buildQuery(filters)}`, {
      headers: authHeader(token),
    }),
  createCrmActivity: (token: string, payload: Record<string, unknown>) =>
    apiRequest<CrmActivityRecord>('/api/v1/crm/activities', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  updateCrmActivity: (token: string, id: string, payload: Record<string, unknown>) =>
    apiRequest<CrmActivityRecord>(`/api/v1/crm/activities/${id}`, {
      method: 'PATCH',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  deleteCrmActivity: (token: string, id: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/crm/activities/${id}`, {
      method: 'DELETE',
      headers: authHeader(token),
    }),
  createCrmDocument: (token: string, payload: Record<string, unknown>) =>
    apiRequest<CrmDocumentRecord>('/api/v1/crm/documents', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  deleteCrmDocument: (token: string, id: string) =>
    apiRequest<{ ok: boolean }>(`/api/v1/crm/documents/${id}`, {
      method: 'DELETE',
      headers: authHeader(token),
    }),
  // One Global AI Business Assistant (Stage 7)
  assistantChat: (
    token: string,
    payload: {
      message: string;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      context?: { activeRoute?: string; selectedCompanyId?: string; selectedCompanyName?: string };
    }
  ) =>
    apiRequest<AssistantChatResponse>('/api/v1/assistant/chat', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
  assistantExecuteAction: (token: string, action: AssistantPendingAction) =>
    apiRequest<{ ok: boolean; message: string }>('/api/v1/assistant/execute-action', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(action),
    }),
  getCrmAlerts: (token: string) =>
    apiRequest<CrmAlertsResponse>('/api/v1/assistant/crm-alerts', {
      headers: authHeader(token),
    }),
  setCrmAlertState: (
    token: string,
    payload: { alert_key: string; state: 'snoozed' | 'dismissed' | 'active'; snooze_days?: number }
  ) =>
    apiRequest<{ ok: boolean }>('/api/v1/assistant/crm-alerts/state', {
      method: 'POST',
      headers: authHeader(token),
      body: JSON.stringify(payload),
    }),
};

export type CrmRelationshipStatus = 'Customer' | 'Prospect' | 'Partner' | 'Inactive';

export interface CrmAccountRecord {
  id: string;
  company_id: string;
  company_code?: string | null;
  company_name?: string;
  legal_name?: string;
  province?: string | null;
  city?: string | null;
  primary_market_name?: string | null;
  verification_status?: VerificationStatus;
  relationship_status: CrmRelationshipStatus;
  account_tier: 'Strategic' | 'Key' | 'Standard';
  health_status: 'Strong' | 'Neutral' | 'At Risk';
  owner_user_id?: string | null;
  owner_name?: string | null;
  next_follow_up_date?: string | null;
  private_notes?: string | null;
  contact_count?: number;
  open_activity_count?: number;
  opportunity_count?: number;
  updated_at: string;
}

export interface CrmContactRecord {
  id: string;
  company_id: string;
  company_name?: string;
  company_code?: string | null;
  facility_id?: string | null;
  facility_name?: string | null;
  full_name: string;
  job_title?: string | null;
  department?: string | null;
  email?: string | null;
  phone?: string | null;
  role_in_deal: string;
  is_primary: number;
  notes?: string | null;
  created_at: string;
}

export interface CrmActivityRecord {
  id: string;
  company_id: string;
  company_name?: string;
  facility_id?: string | null;
  facility_name?: string | null;
  contact_id?: string | null;
  contact_name?: string | null;
  opportunity_id?: string | null;
  activity_type: 'Call' | 'Email' | 'Meeting' | 'Site Visit' | 'Proposal Sent' | 'Note' | 'Follow-up';
  subject: string;
  summary?: string | null;
  activity_date: string;
  due_date?: string | null;
  status: 'Open' | 'Completed' | 'Cancelled';
  owner_name?: string | null;
  created_at: string;
}

export interface CrmDocumentRecord {
  id: string;
  company_id: string;
  company_name?: string;
  title: string;
  document_type: string;
  file_url?: string | null;
  notes?: string | null;
  uploaded_by_name?: string | null;
  created_at: string;
}

export interface CrmSummary {
  customers: number;
  prospects: number;
  partners: number;
  contacts: number;
  open_activities: number;
  overdue_activities: number;
  documents: number;
  recent_activities: CrmActivityRecord[];
}

export interface CrmCompanySnapshot {
  account: CrmAccountRecord | null;
  contacts: CrmContactRecord[];
  activities: CrmActivityRecord[];
  documents: CrmDocumentRecord[];
}

export interface MapFeatureProperties {
  feature_id: string;
  company_id: string;
  company_code: string;
  company_name: string;
  legal_name: string;
  location_name: string;
  location_type: 'Facility' | 'Headquarters' | 'EPC Office';
  coord_precision: string;
  facility_type_name: string;
  province: string;
  city: string;
  industrial_estate: string;
  market_category_id: string;
  market_code: string;
  market_name: string;
  capacity_summary: string;
  operating_status: string;
  overview_summary: string;
  verification_status: VerificationStatus;
  is_public_approved: boolean;
  is_epc: boolean;
  epc_tier: string;
  crm_status?: string;
  capex_count: number;
  opex_count: number;
  opportunity_count: number;
  source_count: number;
  updated_at: string;
}

export interface MapFeatureItem {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
  properties: MapFeatureProperties;
}

export interface MapFeatureCollection {
  type: 'FeatureCollection';
  features: MapFeatureItem[];
  meta: {
    facility_count: number;
    hq_count: number;
  };
}

export interface AssistantMapCommand {
  type: 'filter' | 'focus' | 'reset';
  label: string;
  search?: string;
  market_category_id?: string;
  province?: string;
  verification_status?: string;
  crm_filter?: string;
  capex_only?: boolean;
  company_id?: string;
}

export interface AssistantPendingAction {
  id: string;
  kind:
    | 'classify_account'
    | 'create_activity'
    | 'create_contact'
    | 'complete_activity'
    | 'update_account_follow_up';
  summary: string;
  company_id: string;
  company_name: string;
  payload: Record<string, string | null>;
}

export interface AssistantChatResponse {
  reply: string;
  map_commands: AssistantMapCommand[];
  pending_actions: AssistantPendingAction[];
  provenance_note: string;
}

export type CrmAlertSeverity = 'critical' | 'warning' | 'info';
export type CrmAlertCategory = 'follow_up' | 'pipeline' | 'opportunity' | 'account';

export interface CrmAlertItem {
  alert_key: string;
  severity: CrmAlertSeverity;
  category: CrmAlertCategory;
  title: string;
  description: string;
  recommended_action: string;
  due_date: string | null;
  company_id: string | null;
  company_name: string | null;
  target_route: string;
  ask_prompt: string;
  activity_id?: string | null;
  estimated_value_usd?: number | null;
  stage?: string | null;
}

export interface CrmAlertsResponse {
  generated_at: string;
  summary: {
    critical: number;
    warning: number;
    info: number;
    total: number;
    snoozed_or_dismissed: number;
  };
  alerts: CrmAlertItem[];
}
