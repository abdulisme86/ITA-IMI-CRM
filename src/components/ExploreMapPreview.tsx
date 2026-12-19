import { useMemo, useState } from 'react';
import { ArrowUpRight, Factory, MapPin, Search } from 'lucide-react';
import type { FacilityRecord, MarketCategory } from '../api';
import { VerificationLabel } from './VerificationLabel';

interface ExploreMapPreviewProps {
  facilities: FacilityRecord[];
  markets: MarketCategory[];
  totalCompanies: number;
  onSelectCompany: (companyId: string) => void;
  onOpenCompanies: () => void;
  onOpenIndustryIntel: () => void;
}

export function ExploreMapPreview({
  facilities,
  markets,
  totalCompanies,
  onSelectCompany,
  onOpenCompanies,
  onOpenIndustryIntel,
}: ExploreMapPreviewProps) {
  const [search, setSearch] = useState('');
  const [province, setProvince] = useState('');

  const geolocated = useMemo(
    () => facilities.filter((f) => f.latitude != null && f.longitude != null),
    [facilities]
  );

  const provinces = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of geolocated) {
      if (f.province) {
        map.set(f.province, (map.get(f.province) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [geolocated]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return geolocated.filter((f) => {
      if (province && f.province !== province) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        (f.company_name || '').toLowerCase().includes(q) ||
        (f.province || '').toLowerCase().includes(q) ||
        (f.regency_or_city || '').toLowerCase().includes(q)
      );
    });
  }, [geolocated, search, province]);

  return (
    <div className="space-y-5">
      {/* Compact filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search geolocated facility, company, or city..."
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>
          <select
            value={province}
            onChange={(e) => setProvince(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="">All provinces ({provinces.length})</option>
            {provinces.map(([prov, count]) => (
              <option key={prov} value={prov}>
                {prov} ({count})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
          <span>
            <strong className="font-semibold text-slate-900">{filtered.length}</strong> mapped sites
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-semibold text-slate-900">{totalCompanies}</strong> companies
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-semibold text-slate-900">{markets.length}</strong> sectors
          </span>
        </div>
      </div>

      {/* Main workspace split: 2D Map Stage Frame + live facility index */}
      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7">
          <div>
            <p className="text-xs font-semibold text-slate-500">
              Primary Workspace · 2D Interactive Map
            </p>
            <h2 className="mt-2 text-lg font-bold tracking-tight text-slate-900">
              Indonesia Industrial Geospatial Canvas
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
              {geolocated.length} verified and candidate industrial facilities in your database already carry geographic coordinates across {provinces.length} Indonesian provinces. The interactive 2D MapLibre GL JS canvas with pan, zoom, clustering, synchronized marker popup, and right-side detail panel will mount here in Stage 3 and Stage 4.
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-200 pt-5 sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">Geolocated Sites</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {geolocated.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Provinces Covered</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {provinces.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Company Master</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {totalCompanies}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Core Sectors</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {markets.length}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
            <button
              type="button"
              onClick={onOpenCompanies}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              Browse Company Master
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenIndustryIntel}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Factory className="h-3.5 w-3.5" />
              Industry &amp; EPC Directory
            </button>
          </div>
        </div>

        {/* Live geolocated sites list */}
        <div className="flex flex-col rounded-lg border border-slate-200 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h3 className="text-xs font-bold text-slate-900">
              Geolocated Industrial Facilities
            </h3>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {filtered.length}
            </span>
          </div>
          <div className="max-h-[420px] flex-1 divide-y divide-slate-100 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                No mapped facilities match the current filter.
              </div>
            ) : (
              filtered.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectCompany(f.company_id)}
                  className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900">{f.name}</p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {f.company_name || 'Unknown company'} · {f.province}
                      {f.regency_or_city ? `, ${f.regency_or_city}` : ''}
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] text-slate-400 tabular-nums">
                      <MapPin className="h-3 w-3 shrink-0" />
                      {Number(f.latitude).toFixed(3)}, {Number(f.longitude).toFixed(3)}
                    </p>
                  </div>
                  <div className="shrink-0 pt-0.5">
                    <VerificationLabel status={f.verification_status} />
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
