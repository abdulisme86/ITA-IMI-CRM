import { useState } from 'react';
import { ExternalLink, MapPin, X } from 'lucide-react';
import { api, type CompanyDetailRecord, type MarketCategory } from '../api';
import { VerificationLabel } from './VerificationLabel';

interface CompanyDetailPanelProps {
  token: string;
  detail: CompanyDetailRecord;
  markets: MarketCategory[];
  canEdit: boolean;
  onClose: () => void;
  onShowOnMap?: (companyId: string) => void;
  onUpdated: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}

export function CompanyDetailPanel({
  token,
  detail,
  markets,
  canEdit,
  onClose,
  onShowOnMap,
  onUpdated,
  onError,
}: CompanyDetailPanelProps) {
  const [editMode, setEditMode] = useState(false);
  const [form, setForm] = useState({
    previous_names: detail.previous_names || '',
    corporate_group_name: detail.corporate_group_name || '',
    entity_role: detail.entity_role || 'Operating Company',
    country_of_origin: detail.country_of_origin || 'Indonesia',
    business_classification: detail.business_classification || '',
    main_commodities: detail.main_commodities || '',
    website_url: detail.website_url || '',
    overview_summary: detail.overview_summary || '',
    analyst_notes: detail.analyst_notes || '',
  });
  const [newAlias, setNewAlias] = useState('');
  const [extraMarketId, setExtraMarketId] = useState('');

  return (
    <div className="rounded-lg border border-slate-300 bg-white p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono font-bold text-amber-700">{detail.company_code || 'CMP'}</span>
            <span className="text-slate-400">·</span>
            <span className="font-medium text-slate-600">{detail.entity_role || 'Operating Company'}</span>
            <span className="text-slate-400">·</span>
            <VerificationLabel status={detail.verification_status} />
          </div>
          <h3 className="mt-1.5 text-xl font-bold text-slate-900">
            {detail.common_name} <span className="font-normal text-slate-500">— {detail.legal_name}</span>
          </h3>
          {detail.previous_names && (
            <p className="mt-1 text-xs text-slate-500">Former Name(s): {detail.previous_names}</p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className="text-[11px] font-medium text-slate-500">Completeness</p>
            <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
              {detail.completeness_score ?? 0}%
            </p>
          </div>
          {onShowOnMap && (
            <button
              type="button"
              onClick={() => onShowOnMap(detail.id)}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <MapPin className="h-3.5 w-3.5" />
              Show on Map
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditMode(!editMode)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {editMode ? 'Cancel Edit' : 'Edit Profile'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close company detail"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {detail.missing_fields && detail.missing_fields.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <span className="font-semibold">Missing Fields: </span>
          {detail.missing_fields.join(' · ')}
        </div>
      )}

      {editMode ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.updateCompany(token, detail.id, form);
              setEditMode(false);
              await onUpdated(`Updated company profile for ${detail.common_name}.`);
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Update failed.');
            }
          }}
          className="grid gap-3 border-b border-slate-200 pb-5 sm:grid-cols-2"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700">Previous Names</label>
            <input
              value={form.previous_names}
              onChange={(e) => setForm({ ...form, previous_names: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Corporate Group</label>
            <input
              value={form.corporate_group_name}
              onChange={(e) => setForm({ ...form, corporate_group_name: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Country of Origin</label>
            <input
              value={form.country_of_origin}
              onChange={(e) => setForm({ ...form, country_of_origin: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Official Website</label>
            <input
              value={form.website_url}
              onChange={(e) => setForm({ ...form, website_url: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Business Classification</label>
            <input
              value={form.business_classification}
              onChange={(e) => setForm({ ...form, business_classification: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Main Commodities</label>
            <input
              value={form.main_commodities}
              onChange={(e) => setForm({ ...form, main_commodities: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Company Profile</label>
            <textarea
              rows={2}
              value={form.overview_summary}
              onChange={(e) => setForm({ ...form, overview_summary: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Analyst Notes</label>
            <input
              value={form.analyst_notes}
              onChange={(e) => setForm({ ...form, analyst_notes: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Save Profile Changes
            </button>
          </div>
        </form>
      ) : (
        <div className="grid gap-6 md:grid-cols-3 text-xs">
          <div className="space-y-2 md:col-span-2">
            <p className="font-semibold text-slate-800">Profile &amp; Activities</p>
            <p className="leading-relaxed text-slate-600">
              {detail.overview_summary || detail.business_activities || 'No summary recorded yet.'}
            </p>
            <p className="text-slate-600">
              <span className="font-semibold text-slate-800">Commodities: </span>
              {detail.main_commodities || '—'}
            </p>
            {detail.analyst_notes && (
              <p className="text-slate-600">
                <span className="font-semibold text-slate-800">Analyst Notes: </span>
                {detail.analyst_notes}
              </p>
            )}
          </div>
          <div className="space-y-1.5 text-slate-600">
            <p>
              <span className="font-semibold text-slate-800">Group: </span>
              {detail.corporate_group_name || '—'}
            </p>
            <p>
              <span className="font-semibold text-slate-800">Ownership: </span>
              {detail.ownership_type || '—'} · {detail.country_of_origin || 'Indonesia'}
            </p>
            <p>
              <span className="font-semibold text-slate-800">HQ: </span>
              {[detail.headquarters_city, detail.headquarters_province].filter(Boolean).join(', ') || '—'}
            </p>
            <p>
              <span className="font-semibold text-slate-800">Research Date: </span>
              <span className="font-mono">{detail.research_date || '—'}</span>
            </p>
            {detail.website_url && (
              <p>
                <a
                  href={detail.website_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-amber-700 hover:underline"
                >
                  Official Website <ExternalLink className="h-3 w-3" />
                </a>
              </p>
            )}
          </div>
        </div>
      )}

      {/* Multi-Market Tags & Aliases */}
      <div className="grid gap-6 border-t border-slate-200 pt-5 md:grid-cols-2 text-xs">
        <div>
          <p className="font-semibold text-slate-800">
            Linked Market Categories ({detail.market_links?.length || 0})
          </p>
          <ul className="mt-2 space-y-1 text-slate-600">
            {detail.market_links?.map((ml) => (
              <li key={ml.id}>
                <span className="font-mono font-semibold text-amber-700">{ml.market_code}</span>{' '}
                {ml.market_name}
                {ml.subsector_name ? ` · ${ml.subsector_name}` : ''}
                {ml.is_primary ? ' (Primary)' : ''}
              </li>
            ))}
          </ul>
          {canEdit && (
            <div className="mt-3 flex gap-2">
              <select
                value={extraMarketId}
                onChange={(e) => setExtraMarketId(e.target.value)}
                className="flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">Add secondary market...</option>
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} {m.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!extraMarketId}
                onClick={async () => {
                  if (!extraMarketId) return;
                  try {
                    await api.addCompanyMarketLink(token, detail.id, {
                      market_category_id: extraMarketId,
                      is_primary: false,
                    });
                    setExtraMarketId('');
                    await onUpdated('Secondary market category linked without duplicating company.');
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Failed to link market.');
                  }
                }}
                className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Link
              </button>
            </div>
          )}
        </div>

        <div>
          <p className="font-semibold text-slate-800">
            Name Aliases &amp; Historical Names ({detail.aliases?.length || 0})
          </p>
          <ul className="mt-2 space-y-1 text-slate-600">
            {detail.aliases?.map((al) => (
              <li key={al.id}>
                <span className="font-medium text-slate-800">{al.alias_name}</span> · {al.alias_type}
              </li>
            ))}
          </ul>
          {canEdit && (
            <div className="mt-3 flex gap-2">
              <input
                value={newAlias}
                onChange={(e) => setNewAlias(e.target.value)}
                placeholder="Add former name or abbreviation..."
                className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={!newAlias.trim()}
                onClick={async () => {
                  if (!newAlias.trim()) return;
                  try {
                    await api.addCompanyAlias(token, detail.id, {
                      alias_name: newAlias.trim(),
                      alias_type: 'Former Name',
                    });
                    setNewAlias('');
                    await onUpdated('Alias recorded for duplicate prevention.');
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Failed to add alias.');
                  }
                }}
                className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Add
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Corporate Hierarchy & Facilities */}
      <div className="grid gap-6 border-t border-slate-200 pt-5 md:grid-cols-2 text-xs">
        <div>
          <p className="font-semibold text-slate-800">
            Corporate Hierarchy ({detail.parent_relationships.length + detail.child_relationships.length})
          </p>
          {detail.parent_relationships.length === 0 && detail.child_relationships.length === 0 ? (
            <p className="mt-2 text-slate-500">No mapped corporate parent/subsidiary links.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-slate-600">
              {detail.parent_relationships.map((pr) => (
                <li key={pr.id}>
                  Parent: <span className="font-semibold text-slate-800">{pr.related_company_name}</span> ({pr.relationship_type}
                  {pr.ownership_pct ? ` · ${pr.ownership_pct}%` : ''})
                </li>
              ))}
              {detail.child_relationships.map((cr) => (
                <li key={cr.id}>
                  Subsidiary / Affiliate:{' '}
                  <span className="font-semibold text-slate-800">{cr.related_company_name}</span> ({cr.relationship_type}
                  {cr.ownership_pct ? ` · ${cr.ownership_pct}%` : ''})
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className="font-semibold text-slate-800">
            Linked Plants &amp; Facilities ({detail.facilities.length})
          </p>
          {detail.facilities.length === 0 ? (
            <p className="mt-2 text-slate-500">No plants or operational facilities recorded yet.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-slate-600">
              {detail.facilities.map((f) => (
                <li key={f.id}>
                  <span className="font-mono font-semibold text-amber-700">{f.plant_code}</span>{' '}
                  <span className="font-semibold text-slate-800">{f.name}</span> · {f.province} ({f.facility_type_name})
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Traceable Sources */}
      <div className="border-t border-slate-200 pt-4 text-xs">
        <p className="font-semibold text-slate-800">
          Source References ({detail.sources?.length || 0})
        </p>
        {detail.sources && detail.sources.length > 0 ? (
          <ul className="mt-2 space-y-1 text-slate-600">
            {detail.sources.map((src) => (
              <li key={src.id}>
                <a
                  href={src.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-amber-700 hover:underline"
                >
                  {src.publisher} — {src.title}
                </a>{' '}
                ({src.source_type})
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-slate-500">No linked source citations recorded yet.</p>
        )}
      </div>
    </div>
  );
}
