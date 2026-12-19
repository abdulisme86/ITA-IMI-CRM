import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  Check,
  ExternalLink,
  Factory,
  FileText,
  Lock,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  api,
  type CompanyDetailRecord,
  type CrmCompanySnapshot,
  type CrmRelationshipStatus,
  type EpcContractorDetail,
  type MapFeatureItem,
} from '../api';
import { VerificationLabel } from './VerificationLabel';

interface MapDetailPanelProps {
  token: string;
  feature: MapFeatureItem;
  canWriteCrm: boolean;
  onCrmChanged?: () => void;
  onClose: () => void;
  onOpenCompanyProfile: (companyId: string) => void;
  onOpenOpportunities: () => void;
}

export function MapDetailPanel({
  token,
  feature,
  canWriteCrm,
  onCrmChanged,
  onClose,
  onOpenCompanyProfile,
  onOpenOpportunities,
}: MapDetailPanelProps) {
  const props = feature.properties;
  const [companyDetail, setCompanyDetail] = useState<CompanyDetailRecord | null>(null);
  const [epcDetail, setEpcDetail] = useState<EpcContractorDetail | null>(null);
  const [crm, setCrm] = useState<CrmCompanySnapshot>({
    account: null,
    contacts: [],
    activities: [],
    documents: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingCrm, setSavingCrm] = useState(false);

  // Quick inline CRM forms
  const [showAddContact, setShowAddContact] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactTitle, setContactTitle] = useState('');
  const [contactEmail, setContactEmail] = useState('');

  const [showAddActivity, setShowAddActivity] = useState(false);
  const [activitySubject, setActivitySubject] = useState('');
  const [activityType, setActivityType] = useState('Follow-up');

  const [showAddDoc, setShowAddDoc] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docUrl, setDocUrl] = useState('');

  const reloadCrm = useCallback(async () => {
    try {
      const snap = await api.getCrmCompanySnapshot(token, props.company_id);
      setCrm(snap);
    } catch {
      // ignore non-blocking refresh error
    }
  }, [token, props.company_id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setCompanyDetail(null);
    setEpcDetail(null);
    setShowAddContact(false);
    setShowAddActivity(false);
    setShowAddDoc(false);

    const reqs: Promise<void>[] = [
      api.getCompanyDetail(token, props.company_id).then((detail) => {
        if (active) setCompanyDetail(detail);
      }),
      api.getCrmCompanySnapshot(token, props.company_id).then((snap) => {
        if (active) setCrm(snap);
      }),
    ];

    if (props.is_epc) {
      reqs.push(
        api
          .getEpcContractorDetail(token, props.company_id)
          .then((epc) => {
            if (active) setEpcDetail(epc);
          })
          .catch(() => {
            // Non-blocking if EPC profile isn't returned
          })
      );
    }

    Promise.all(reqs)
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load location details.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, props.company_id, props.is_epc]);

  const handleClassify = async (nextStatus: CrmRelationshipStatus) => {
    setSavingCrm(true);
    try {
      await api.upsertCrmAccount(token, props.company_id, {
        relationship_status: nextStatus,
        account_tier: crm.account?.account_tier || 'Standard',
        health_status: crm.account?.health_status || 'Neutral',
        next_follow_up_date: crm.account?.next_follow_up_date || null,
        private_notes: crm.account?.private_notes || null,
      });
      await reloadCrm();
      onCrmChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update relationship status.');
    } finally {
      setSavingCrm(false);
    }
  };

  const [lng, lat] = feature.geometry.coordinates;
  const matchingFacility = companyDetail?.facilities.find((f) => f.id === props.feature_id);

  return (
    <aside
      aria-label="Selected location details"
      className="flex h-full w-full flex-col border-l border-slate-200 bg-white lg:w-[410px] lg:shrink-0"
    >
      {/* Panel header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-slate-500">
            {props.location_type}
            {props.company_code ? ` · ${props.company_code}` : ''}
          </p>
          <h2 className="mt-0.5 truncate text-sm font-bold text-slate-900">
            {props.company_name}
          </h2>
          <p className="mt-0.5 truncate text-xs text-slate-600">{props.location_name}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close detail panel"
          className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
        {error && (
          <div className="m-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}

        {/* Provenance summary strip */}
        <div className="flex items-center justify-between gap-3 bg-slate-50 px-5 py-2.5 text-xs">
          <VerificationLabel status={props.verification_status} />
          <span className="text-[11px] text-slate-500 tabular-nums">
            {props.updated_at ? `Updated ${props.updated_at.slice(0, 10)}` : 'Research record'}
          </span>
        </div>

        {/* SECTION 1: PUBLIC / MARKET INTELLIGENCE */}
        <div className="px-5 py-4 space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Factory className="h-3.5 w-3.5 text-slate-500" />
            Public Market Intelligence
          </div>

          {/* Company Profile */}
          <section className="space-y-1.5 text-xs">
            <h3 className="font-semibold text-slate-800">Company Profile</h3>
            <p className="leading-relaxed text-slate-600">
              {companyDetail?.overview_summary ||
                props.overview_summary ||
                'No summary recorded yet.'}
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 pt-1 text-[11px]">
              <div>
                <dt className="text-slate-500">Legal Name</dt>
                <dd className="font-medium text-slate-900">{props.legal_name}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Corporate Group</dt>
                <dd className="font-medium text-slate-900">
                  {companyDetail?.corporate_group_name || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Ownership</dt>
                <dd className="font-medium text-slate-900">
                  {companyDetail?.ownership_type || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Origin</dt>
                <dd className="font-medium text-slate-900">
                  {companyDetail?.country_of_origin || '—'}
                </dd>
              </div>
            </dl>
            {companyDetail?.website_url && (
              <a
                href={companyDetail.website_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 pt-1 text-[11px] font-semibold text-slate-700 hover:text-slate-900 hover:underline"
              >
                Official website
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </section>

          {/* Industry Classification */}
          <section className="space-y-1.5 border-t border-slate-100 pt-3.5 text-xs">
            <h3 className="font-semibold text-slate-800">Industry Classification</h3>
            <p className="text-slate-700">
              {props.market_code ? `${props.market_code} · ` : ''}
              {props.market_name}
            </p>
            <p className="text-[11px] text-slate-500">
              {props.facility_type_name}
              {props.is_epc && props.epc_tier ? ` · EPC ${props.epc_tier}` : ''}
            </p>
            {companyDetail?.main_commodities && (
              <p className="text-[11px] text-slate-600">
                <span className="font-semibold text-slate-700">Commodities: </span>
                {companyDetail.main_commodities}
              </p>
            )}
          </section>

          {/* Business Information */}
          <section className="space-y-1.5 border-t border-slate-100 pt-3.5 text-xs">
            <h3 className="font-semibold text-slate-800">Business Information</h3>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
              <div>
                <dt className="text-slate-500">Operating Status</dt>
                <dd className="font-medium text-slate-900">{props.operating_status}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Capacity / Presence</dt>
                <dd className="font-medium text-slate-900">
                  {props.capacity_summary || '—'}
                </dd>
              </div>
              {matchingFacility?.process_technology && (
                <div className="col-span-2">
                  <dt className="text-slate-500">Process Technology</dt>
                  <dd className="font-medium text-slate-900">
                    {matchingFacility.process_technology}
                  </dd>
                </div>
              )}
              {epcDetail && (
                <div className="col-span-2">
                  <dt className="text-slate-500">EPC Capabilities</dt>
                  <dd className="font-medium text-slate-900">
                    {epcDetail.epc_capabilities_summary || epcDetail.contractor_role}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* Location Information */}
          <section className="space-y-1.5 border-t border-slate-100 pt-3.5 text-xs">
            <h3 className="font-semibold text-slate-800">Location Information</h3>
            <p className="text-slate-700">
              {props.city ? `${props.city}, ` : ''}
              {props.province || 'Indonesia'}
            </p>
            {props.industrial_estate && (
              <p className="text-[11px] text-slate-600">{props.industrial_estate}</p>
            )}
            <p className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 tabular-nums">
              <MapPin className="h-3 w-3 shrink-0" />
              {lat.toFixed(4)}, {lng.toFixed(4)} · {props.coord_precision}
            </p>
          </section>

          {/* Related Projects */}
          <section className="space-y-2 border-t border-slate-100 pt-3.5 text-xs">
            <h3 className="font-semibold text-slate-800">Related Projects</h3>
            {loading ? (
              <p className="text-[11px] text-slate-500">Loading project disclosures...</p>
            ) : (
              <>
                {companyDetail && companyDetail.capex_projects.length > 0 && (
                  <ul className="space-y-1.5">
                    {companyDetail.capex_projects.map((p) => (
                      <li key={p.id} className="text-[11px] text-slate-700">
                        <span className="font-semibold text-slate-900">CAPEX:</span>{' '}
                        {p.project_name} · {p.project_stage}
                      </li>
                    ))}
                  </ul>
                )}
                {companyDetail && companyDetail.opex_needs.length > 0 && (
                  <ul className="space-y-1.5">
                    {companyDetail.opex_needs.map((o) => (
                      <li key={o.id} className="text-[11px] text-slate-700">
                        <span className="font-semibold text-slate-900">OPEX:</span>{' '}
                        {o.need_title} · {o.recurrence}
                      </li>
                    ))}
                  </ul>
                )}
                {epcDetail && epcDetail.projects.length > 0 && (
                  <ul className="space-y-1.5">
                    {epcDetail.projects.slice(0, 4).map((ref) => (
                      <li key={ref.id} className="text-[11px] text-slate-700">
                        <span className="font-semibold text-slate-900">EPC Ref:</span>{' '}
                        {ref.project_name} ({ref.project_status})
                      </li>
                    ))}
                  </ul>
                )}
                {(!companyDetail ||
                  (companyDetail.capex_projects.length === 0 &&
                    companyDetail.opex_needs.length === 0)) &&
                  (!epcDetail || epcDetail.projects.length === 0) && (
                    <p className="text-[11px] text-slate-500">
                      No CAPEX, OPEX, or EPC project references linked yet.
                    </p>
                  )}
              </>
            )}
          </section>

          {/* Source count */}
          {companyDetail && companyDetail.sources && companyDetail.sources.length > 0 && (
            <section className="space-y-1.5 border-t border-slate-100 pt-3.5 text-xs">
              <h3 className="font-semibold text-slate-800">
                Research Sources ({companyDetail.sources.length})
              </h3>
              <ul className="space-y-1">
                {companyDetail.sources.slice(0, 3).map((src) => (
                  <li key={src.id} className="text-[11px] text-slate-600">
                    <a
                      href={src.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-slate-800 hover:underline"
                    >
                      {src.title}
                    </a>{' '}
                    · {src.publisher}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* SECTION 2: TENANT-PRIVATE CRM WORKSPACE */}
        <div className="bg-slate-50/70 px-5 py-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Lock className="h-3.5 w-3.5 text-slate-500" />
              Tenant-Private CRM Workspace
            </div>
            {savingCrm && (
              <span className="text-[11px] font-medium text-slate-500">Saving...</span>
            )}
          </div>

          {/* Customer Relationship */}
          <section className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-800">Customer Relationship</h3>
              {canWriteCrm && crm.account && (
                <button
                  type="button"
                  disabled={savingCrm}
                  onClick={async () => {
                    setSavingCrm(true);
                    setError(null);
                    try {
                      await api.removeCrmAccount(token, props.company_id);
                      await reloadCrm();
                      onCrmChanged?.();
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : 'Failed to clear classification.'
                      );
                    } finally {
                      setSavingCrm(false);
                    }
                  }}
                  className="text-[11px] font-semibold text-slate-500 hover:text-rose-700"
                >
                  Clear
                </button>
              )}
            </div>

            {crm.account ? (
              <p className="text-[11px] text-slate-700">
                <span className="font-semibold text-slate-900">
                  {crm.account.relationship_status}
                </span>
                {' · '}
                {crm.account.account_tier} · {crm.account.health_status}
                {crm.account.next_follow_up_date
                  ? ` · Next ${crm.account.next_follow_up_date}`
                  : ''}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">
                Unclassified account — not yet tagged in your private CRM.
              </p>
            )}

            {canWriteCrm && (
              <div className="grid grid-cols-4 gap-1 pt-0.5">
                {(['Customer', 'Prospect', 'Partner', 'Inactive'] as const).map((status) => {
                  const active = crm.account?.relationship_status === status;
                  return (
                    <button
                      key={status}
                      type="button"
                      disabled={savingCrm}
                      onClick={() => void handleClassify(status)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {status}
                    </button>
                  );
                })}
              </div>
            )}

            {crm.account?.private_notes && (
              <p className="text-[11px] leading-relaxed text-slate-600">
                {crm.account.private_notes}
              </p>
            )}
          </section>

          {/* Contact Information */}
          <section className="space-y-2 border-t border-slate-200/80 pt-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-800">
                Contact Information ({crm.contacts.length})
              </h3>
              {canWriteCrm && (
                <button
                  type="button"
                  onClick={() => setShowAddContact((v) => !v)}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-700 hover:text-slate-900"
                >
                  <Plus className="h-3 w-3" />
                  {showAddContact ? 'Cancel' : 'Add'}
                </button>
              )}
            </div>

            {showAddContact && canWriteCrm && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!contactName.trim()) return;
                  setSavingCrm(true);
                  setError(null);
                  try {
                    await api.createCrmContact(token, {
                      company_id: props.company_id,
                      facility_id: matchingFacility?.id || null,
                      full_name: contactName.trim(),
                      job_title: contactTitle.trim() || null,
                      email: contactEmail.trim() || null,
                      role_in_deal: 'Stakeholder',
                    });
                    setContactName('');
                    setContactTitle('');
                    setContactEmail('');
                    setShowAddContact(false);
                    await reloadCrm();
                    onCrmChanged?.();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed to save contact.');
                  } finally {
                    setSavingCrm(false);
                  }
                }}
                className="space-y-1.5 rounded-md border border-slate-200 bg-white p-2.5"
              >
                <input
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Full name *"
                  className="w-full rounded border border-slate-300 px-2 py-1 text-[11px]"
                />
                <input
                  value={contactTitle}
                  onChange={(e) => setContactTitle(e.target.value)}
                  placeholder="Job title"
                  className="w-full rounded border border-slate-300 px-2 py-1 text-[11px]"
                />
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full rounded border border-slate-300 px-2 py-1 text-[11px]"
                />
                <button
                  type="submit"
                  disabled={savingCrm}
                  className="w-full rounded bg-slate-900 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Save Contact
                </button>
              </form>
            )}

            {crm.contacts.length > 0 ? (
              <ul className="space-y-2">
                {crm.contacts.map((ct) => (
                  <li key={ct.id} className="flex items-start justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{ct.full_name}</p>
                      <p className="text-slate-600 truncate">
                        {[ct.job_title, ct.role_in_deal].filter(Boolean).join(' · ')}
                      </p>
                      {(ct.email || ct.phone) && (
                        <p className="font-mono text-[10px] text-slate-500 truncate">
                          {[ct.email, ct.phone].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                    {canWriteCrm && (
                      <button
                        type="button"
                        onClick={async () => {
                          setSavingCrm(true);
                          try {
                            await api.deleteCrmContact(token, ct.id);
                            await reloadCrm();
                            onCrmChanged?.();
                          } finally {
                            setSavingCrm(false);
                          }
                        }}
                        aria-label={`Delete ${ct.full_name}`}
                        className="shrink-0 p-0.5 text-slate-400 hover:text-rose-700"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              !epcDetail?.bd_contacts && (
                <p className="text-[11px] text-slate-500">No private CRM contacts saved yet.</p>
              )
            )}

            {epcDetail?.bd_contacts && (
              <p className="text-[11px] text-slate-600 border-t border-slate-200/60 pt-1.5">
                <span className="font-medium text-slate-500">Public EPC note: </span>
                {epcDetail.bd_contacts}
              </p>
            )}
          </section>

          {/* Business Opportunities */}
          <section className="space-y-1.5 border-t border-slate-200/80 pt-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-800">
                Business Opportunities ({companyDetail?.opportunities.length ?? props.opportunity_count})
              </h3>
              <button
                type="button"
                onClick={onOpenOpportunities}
                className="text-[11px] font-semibold text-slate-700 hover:text-slate-900 hover:underline"
              >
                Manage
              </button>
            </div>
            {companyDetail && companyDetail.opportunities.length > 0 ? (
              <ul className="space-y-2">
                {companyDetail.opportunities.map((opp) => (
                  <li key={opp.id} className="text-[11px] text-slate-700">
                    <p className="font-semibold text-slate-900">{opp.title}</p>
                    <p className="text-slate-500 tabular-nums">
                      {opp.opportunity_stage}
                      {opp.estimated_value_usd
                        ? ` · USD ${Number(opp.estimated_value_usd).toLocaleString()}`
                        : ''}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500">
                No active opportunities linked to this company.
              </p>
            )}
          </section>

          {/* Sales Activities */}
          <section className="space-y-2 border-t border-slate-200/80 pt-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-800">
                Sales Activities ({crm.activities.length})
              </h3>
              {canWriteCrm && (
                <button
                  type="button"
                  onClick={() => setShowAddActivity((v) => !v)}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-700 hover:text-slate-900"
                >
                  <Plus className="h-3 w-3" />
                  {showAddActivity ? 'Cancel' : 'Log'}
                </button>
              )}
            </div>

            {showAddActivity && canWriteCrm && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!activitySubject.trim()) return;
                  setSavingCrm(true);
                  setError(null);
                  try {
                    const today = new Date().toISOString().slice(0, 10);
                    await api.createCrmActivity(token, {
                      company_id: props.company_id,
                      facility_id: matchingFacility?.id || null,
                      activity_type: activityType,
                      subject: activitySubject.trim(),
                      activity_date: today,
                    });
                    setActivitySubject('');
                    setShowAddActivity(false);
                    await reloadCrm();
                    onCrmChanged?.();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed to log activity.');
                  } finally {
                    setSavingCrm(false);
                  }
                }}
                className="space-y-1.5 rounded-md border border-slate-200 bg-white p-2.5"
              >
                <select
                  value={activityType}
                  onChange={(e) => setActivityType(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                >
                  <option value="Call">Call</option>
                  <option value="Email">Email</option>
                  <option value="Meeting">Meeting</option>
                  <option value="Site Visit">Site Visit</option>
                  <option value="Proposal Sent">Proposal Sent</option>
                  <option value="Follow-up">Follow-up</option>
                  <option value="Note">Note</option>
                </select>
                <input
                  required
                  value={activitySubject}
                  onChange={(e) => setActivitySubject(e.target.value)}
                  placeholder="Summary / next step *"
                  className="w-full rounded border border-slate-300 px-2 py-1 text-[11px]"
                />
                <button
                  type="submit"
                  disabled={savingCrm}
                  className="w-full rounded bg-slate-900 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Save Activity
                </button>
              </form>
            )}

            {crm.activities.length > 0 ? (
              <ul className="space-y-2">
                {crm.activities.map((act) => (
                  <li key={act.id} className="flex items-start justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{act.subject}</p>
                      <p className="text-slate-500 tabular-nums">
                        {act.activity_type} · {act.activity_date} · {act.status}
                      </p>
                    </div>
                    {canWriteCrm && act.status === 'Open' && (
                      <button
                        type="button"
                        onClick={async () => {
                          setSavingCrm(true);
                          try {
                            await api.updateCrmActivity(token, act.id, { status: 'Completed' });
                            await reloadCrm();
                            onCrmChanged?.();
                          } finally {
                            setSavingCrm(false);
                          }
                        }}
                        aria-label={`Complete ${act.subject}`}
                        title="Mark completed"
                        className="shrink-0 p-0.5 text-slate-500 hover:text-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500">
                No calls, visits, or follow-ups logged yet.
              </p>
            )}
          </section>

          {/* Documents and Attachments */}
          <section className="space-y-2 border-t border-slate-200/80 pt-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-800">
                Documents and Attachments ({crm.documents.length})
              </h3>
              {canWriteCrm && (
                <button
                  type="button"
                  onClick={() => setShowAddDoc((v) => !v)}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-700 hover:text-slate-900"
                >
                  <Plus className="h-3 w-3" />
                  {showAddDoc ? 'Cancel' : 'Add'}
                </button>
              )}
            </div>

            {showAddDoc && canWriteCrm && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!docTitle.trim()) return;
                  setSavingCrm(true);
                  setError(null);
                  try {
                    await api.createCrmDocument(token, {
                      company_id: props.company_id,
                      title: docTitle.trim(),
                      file_url: docUrl.trim() || null,
                      document_type: 'General',
                    });
                    setDocTitle('');
                    setDocUrl('');
                    setShowAddDoc(false);
                    await reloadCrm();
                    onCrmChanged?.();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed to save document.');
                  } finally {
                    setSavingCrm(false);
                  }
                }}
                className="space-y-1.5 rounded-md border border-slate-200 bg-white p-2.5"
              >
                <input
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Document title *"
                  className="w-full rounded border border-slate-300 px-2 py-1 text-[11px]"
                />
                <input
                  value={docUrl}
                  onChange={(e) => setDocUrl(e.target.value)}
                  placeholder="Link URL (https://...)"
                  className="w-full rounded border border-slate-300 px-2 py-1 text-[11px]"
                />
                <button
                  type="submit"
                  disabled={savingCrm}
                  className="w-full rounded bg-slate-900 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Save Document
                </button>
              </form>
            )}

            {crm.documents.length > 0 ? (
              <ul className="space-y-1.5">
                {crm.documents.map((doc) => {
                  const safeUrl =
                    doc.file_url && /^https?:\/\//i.test(doc.file_url) ? doc.file_url : null;
                  return (
                    <li key={doc.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <FileText className="h-3 w-3 shrink-0 text-slate-400" />
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="truncate font-medium text-slate-800 hover:underline"
                          >
                            {doc.title}
                          </a>
                        ) : (
                          <span className="truncate text-slate-700">{doc.title}</span>
                        )}
                      </div>
                      {canWriteCrm && (
                        <button
                          type="button"
                          onClick={async () => {
                            setSavingCrm(true);
                            try {
                              await api.deleteCrmDocument(token, doc.id);
                              await reloadCrm();
                              onCrmChanged?.();
                            } finally {
                              setSavingCrm(false);
                            }
                          }}
                          aria-label={`Delete ${doc.title}`}
                          className="shrink-0 p-0.5 text-slate-400 hover:text-rose-700"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                <FileText className="h-3 w-3 shrink-0" />
                No attachments linked yet.
              </p>
            )}
          </section>
        </div>
      </div>

      {/* Footer actions */}
      <div className="flex items-center gap-2 border-t border-slate-200 bg-white px-5 py-3">
        <button
          type="button"
          onClick={() => onOpenCompanyProfile(props.company_id)}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
        >
          <Building2 className="h-3.5 w-3.5" />
          Open Company Profile
        </button>
        <button
          type="button"
          onClick={onOpenOpportunities}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
        >
          Deals
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  );
}
