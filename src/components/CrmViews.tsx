import { useCallback, useEffect, useState } from 'react';
import { Check, MapPin, Plus, Search, Trash2 } from 'lucide-react';
import {
  api,
  type CompanyRecord,
  type CrmAccountRecord,
  type CrmActivityRecord,
  type CrmContactRecord,
  type CrmRelationshipStatus,
  type FacilityRecord,
} from '../api';

/* -------------------------------------------------------------------------- */
/* Customers / Prospects Management View                                      */
/* -------------------------------------------------------------------------- */
export function CrmAccountsView({
  token,
  defaultStatus,
  allCompanies,
  canWrite,
  onSelectCompany,
  onShowOnMap,
  onChanged,
}: {
  token: string;
  defaultStatus: 'Customer' | 'Prospect';
  allCompanies: CompanyRecord[];
  canWrite: boolean;
  onSelectCompany: (companyId: string) => void;
  onShowOnMap: (companyId: string) => void;
  onChanged: () => void;
}) {
  const [accounts, setAccounts] = useState<CrmAccountRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [companyId, setCompanyId] = useState('');
  const [relStatus, setRelStatus] = useState<CrmRelationshipStatus>(defaultStatus);
  const [tier, setTier] = useState<'Strategic' | 'Key' | 'Standard'>('Key');
  const [health, setHealth] = useState<'Strong' | 'Neutral' | 'At Risk'>('Neutral');
  const [followUp, setFollowUp] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setRelStatus(defaultStatus);
  }, [defaultStatus]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await api.getCrmAccounts(token, {
        status: defaultStatus,
        search: search.trim() || undefined,
      });
      setAccounts(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load CRM accounts.');
    } finally {
      setLoading(false);
    }
  }, [token, defaultStatus, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId) return;
    setSaving(true);
    setError(null);
    try {
      await api.upsertCrmAccount(token, companyId, {
        relationship_status: relStatus,
        account_tier: tier,
        health_status: health,
        next_follow_up_date: followUp || null,
        private_notes: notes.trim() || null,
      });
      setShowForm(false);
      setCompanyId('');
      setFollowUp('');
      setNotes('');
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to classify account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${defaultStatus.toLowerCase()} accounts...`}
            className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-slate-900 focus:outline-none"
          />
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Add {defaultStatus}
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {showForm && canWrite && (
        <form
          onSubmit={handleSave}
          className="rounded-lg border border-slate-200 bg-white p-5 grid gap-4 md:grid-cols-6"
        >
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Company Master Record</label>
            <select
              required
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Select company...</option>
              {allCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.common_name} ({c.headquarters_province || 'Indonesia'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Classification</label>
            <select
              value={relStatus}
              onChange={(e) => setRelStatus(e.target.value as CrmRelationshipStatus)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="Customer">Customer</option>
              <option value="Prospect">Prospect</option>
              <option value="Partner">Partner</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Tier</label>
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value as 'Strategic' | 'Key' | 'Standard')}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="Strategic">Strategic</option>
              <option value="Key">Key</option>
              <option value="Standard">Standard</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Health</label>
            <select
              value={health}
              onChange={(e) => setHealth(e.target.value as 'Strong' | 'Neutral' | 'At Risk')}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="Strong">Strong</option>
              <option value="Neutral">Neutral</option>
              <option value="At Risk">At Risk</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Next Follow-up</label>
            <input
              type="date"
              value={followUp}
              onChange={(e) => setFollowUp(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="md:col-span-5">
            <label className="block text-xs font-semibold text-slate-700">Private Account Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Internal relationship context (strictly private CRM)..."
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {defaultStatus === 'Customer' ? 'Customers' : 'Prospects'}
            </h2>
            <p className="text-[11px] text-slate-500">
              Tenant-private CRM records linked directly to the Company Master (no duplicates).
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {accounts.length} records
          </span>
        </div>

        {loading ? (
          <div className="px-5 py-10 text-xs text-slate-500">Loading accounts...</div>
        ) : accounts.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-semibold text-slate-900">
              No {defaultStatus.toLowerCase()} accounts classified yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tag any company from the Company Master or click a marker on Explore Map to classify it here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Company</th>
                  <th className="px-4 py-2.5">Tier / Health</th>
                  <th className="px-4 py-2.5">Province</th>
                  <th className="px-4 py-2.5 text-right">Contacts</th>
                  <th className="px-4 py-2.5 text-right">Deals</th>
                  <th className="px-4 py-2.5">Follow-up</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onSelectCompany(acc.company_id)}
                        className="font-semibold text-slate-900 hover:underline text-left"
                      >
                        {acc.company_name}
                      </button>
                      <p className="text-[11px] text-slate-500">
                        {acc.primary_market_name || 'Unclassified sector'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {acc.account_tier} · {acc.health_status}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{acc.province || '—'}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {acc.contact_count ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {acc.opportunity_count ?? 0}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                      {acc.next_follow_up_date || '—'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onShowOnMap(acc.company_id)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                          Map
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.removeCrmAccount(token, acc.company_id);
                              await load();
                              onChanged();
                            }}
                            title="Remove CRM classification"
                            className="text-slate-400 hover:text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Contacts View                                                              */
/* -------------------------------------------------------------------------- */
export function CrmContactsView({
  token,
  allCompanies,
  facilities,
  canWrite,
  onShowOnMap,
  onChanged,
}: {
  token: string;
  allCompanies: CompanyRecord[];
  facilities: FacilityRecord[];
  canWrite: boolean;
  onShowOnMap: (companyId: string) => void;
  onChanged: () => void;
}) {
  const [contacts, setContacts] = useState<CrmContactRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] = useState({
    company_id: '',
    facility_id: '',
    full_name: '',
    job_title: '',
    email: '',
    phone: '',
    role_in_deal: 'Decision Maker',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await api.getCrmContacts(token, { search: search.trim() || undefined });
      setContacts(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load contacts.');
    } finally {
      setLoading(false);
    }
  }, [token, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const companyFacilities = facilities.filter((f) => f.company_id === form.company_id);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createCrmContact(token, form);
      setShowForm(false);
      setForm({
        company_id: '',
        facility_id: '',
        full_name: '',
        job_title: '',
        email: '',
        phone: '',
        role_in_deal: 'Decision Maker',
      });
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save contact.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contact name, title, email, company..."
            className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-slate-900 focus:outline-none"
          />
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Contact
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {showForm && canWrite && (
        <form
          onSubmit={handleCreate}
          className="rounded-lg border border-slate-200 bg-white p-5 grid gap-4 md:grid-cols-4"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700">Company</label>
            <select
              required
              value={form.company_id}
              onChange={(e) => setForm({ ...form, company_id: e.target.value, facility_id: '' })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Select company...</option>
              {allCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.common_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Facility (optional)</label>
            <select
              value={form.facility_id}
              onChange={(e) => setForm({ ...form, facility_id: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Any / HQ</option>
              {companyFacilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Full Name</label>
            <input
              type="text"
              required
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Job Title</label>
            <input
              type="text"
              value={form.job_title}
              onChange={(e) => setForm({ ...form, job_title: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Email</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Phone</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Role</label>
            <select
              value={form.role_in_deal}
              onChange={(e) => setForm({ ...form, role_in_deal: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="Decision Maker">Decision Maker</option>
              <option value="Technical Evaluator">Technical Evaluator</option>
              <option value="Procurement">Procurement</option>
              <option value="Champion">Champion</option>
              <option value="Stakeholder">Stakeholder</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="w-full rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Save Contact
            </button>
          </div>
        </form>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-bold text-slate-900">Stakeholder Contacts</h2>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {contacts.length} contacts
          </span>
        </div>

        {loading ? (
          <div className="px-5 py-10 text-xs text-slate-500">Loading contacts...</div>
        ) : contacts.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-semibold text-slate-900">No contacts saved yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Add stakeholder contacts here or directly from any marker&apos;s right-side detail panel on Explore Map.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Company / Facility</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Email / Phone</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contacts.map((ct) => (
                  <tr key={ct.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{ct.full_name}</p>
                      <p className="text-[11px] text-slate-500">{ct.job_title || '—'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{ct.company_name}</p>
                      {ct.facility_name && (
                        <p className="text-[11px] text-slate-500">{ct.facility_name}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{ct.role_in_deal}</td>
                    <td className="px-4 py-3 text-slate-600">
                      <p className="font-mono text-[11px]">{ct.email || '—'}</p>
                      <p className="font-mono text-[11px] text-slate-500">{ct.phone || ''}</p>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onShowOnMap(ct.company_id)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                          Map
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteCrmContact(token, ct.id);
                              await load();
                              onChanged();
                            }}
                            title="Delete contact"
                            className="text-slate-400 hover:text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Activities & Follow-ups View                                               */
/* -------------------------------------------------------------------------- */
export function CrmActivitiesView({
  token,
  allCompanies,
  canWrite,
  onShowOnMap,
  onChanged,
}: {
  token: string;
  allCompanies: CompanyRecord[];
  canWrite: boolean;
  onShowOnMap: (companyId: string) => void;
  onChanged: () => void;
}) {
  const [activities, setActivities] = useState<CrmActivityRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    company_id: '',
    activity_type: 'Follow-up',
    subject: '',
    summary: '',
    activity_date: today,
    due_date: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await api.getCrmActivities(token, {
        status: statusFilter || undefined,
      });
      setActivities(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load activities.');
    } finally {
      setLoading(false);
    }
  }, [token, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createCrmActivity(token, {
        ...form,
        due_date: form.due_date || null,
        summary: form.summary.trim() || null,
      });
      setShowForm(false);
      setForm({
        company_id: '',
        activity_type: 'Follow-up',
        subject: '',
        summary: '',
        activity_date: today,
        due_date: '',
      });
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log activity.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {[
            { id: '', label: 'All' },
            { id: 'Open', label: 'Open' },
            { id: 'Completed', label: 'Completed' },
          ].map((tab) => (
            <button
              key={tab.id || 'all'}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Activity
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {showForm && canWrite && (
        <form
          onSubmit={handleCreate}
          className="rounded-lg border border-slate-200 bg-white p-5 grid gap-4 md:grid-cols-4"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700">Company</label>
            <select
              required
              value={form.company_id}
              onChange={(e) => setForm({ ...form, company_id: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Select company...</option>
              {allCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.common_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Type</label>
            <select
              value={form.activity_type}
              onChange={(e) => setForm({ ...form, activity_type: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="Call">Call</option>
              <option value="Email">Email</option>
              <option value="Meeting">Meeting</option>
              <option value="Site Visit">Site Visit</option>
              <option value="Proposal Sent">Proposal Sent</option>
              <option value="Follow-up">Follow-up</option>
              <option value="Note">Note</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Activity Date</label>
            <input
              type="date"
              required
              value={form.activity_date}
              onChange={(e) => setForm({ ...form, activity_date: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Due Date (optional)</label>
            <input
              type="date"
              value={form.due_date}
              onChange={(e) => setForm({ ...form, due_date: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Subject</label>
            <input
              type="text"
              required
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              placeholder="e.g., Technical meeting for water polishing skid"
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Notes</label>
            <input
              type="text"
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="w-full rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Save Activity
            </button>
          </div>
        </form>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-bold text-slate-900">Activities &amp; Follow-ups</h2>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {activities.length} items
          </span>
        </div>

        {loading ? (
          <div className="px-5 py-10 text-xs text-slate-500">Loading activities...</div>
        ) : activities.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-semibold text-slate-900">No activities logged yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Record calls, site visits, proposals, or follow-ups to track engagement across accounts.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {activities.map((act) => {
              const isOverdue = act.status === 'Open' && act.due_date && act.due_date < today;
              return (
                <div
                  key={act.id}
                  className="flex flex-wrap items-start justify-between gap-4 px-5 py-3.5 text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-slate-900">
                      {act.subject}
                      <span className="ml-2 font-normal text-slate-500">
                        {act.activity_type}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {act.company_name}
                      {act.contact_name ? ` · ${act.contact_name}` : ''}
                      <span className="ml-2 font-mono text-slate-500 tabular-nums">
                        {act.activity_date}
                        {act.due_date ? ` · Due ${act.due_date}` : ''}
                      </span>
                      {isOverdue && (
                        <span className="ml-2 font-semibold text-rose-700">Overdue</span>
                      )}
                    </p>
                    {act.summary && <p className="text-[11px] text-slate-500">{act.summary}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onShowOnMap(act.company_id)}
                      className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      Map
                    </button>
                    {canWrite && act.status === 'Open' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateCrmActivity(token, act.id, { status: 'Completed' });
                          await load();
                          onChanged();
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Check className="h-3 w-3" />
                        Done
                      </button>
                    )}
                    {act.status === 'Completed' && (
                      <span className="font-semibold text-emerald-700">Completed</span>
                    )}
                    {canWrite && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteCrmActivity(token, act.id);
                          await load();
                          onChanged();
                        }}
                        title="Delete activity"
                        className="text-slate-400 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
