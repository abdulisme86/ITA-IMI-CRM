import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ExternalLink, Factory, Search } from 'lucide-react';
import {
  api,
  type CompanyRecord,
  type FacilityRecord,
  type MarketCategory,
  type PublicStats,
  type PublishedInsight,
} from '../api';
import { VerificationLabel } from './VerificationLabel';

interface PublicPortalProps {
  onOpenWorkspace: () => void;
}

export function PublicPortal({ onOpenWorkspace }: PublicPortalProps) {
  const [markets, setMarkets] = useState<MarketCategory[]>([]);
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [facilities, setFacilities] = useState<FacilityRecord[]>([]);
  const [insights, setInsights] = useState<PublishedInsight[]>([]);
  const [directoryTab, setDirectoryTab] = useState<'companies' | 'facilities'>('companies');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMarketId, setSelectedMarketId] = useState('');
  const [selectedProvince, setSelectedProvince] = useState('');
  const [selectedCompany, setSelectedCompany] = useState<CompanyRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [plantImgFailed, setPlantImgFailed] = useState(false);

  const loadDirectory = useCallback(
    async (opts?: { search?: string; marketId?: string; province?: string }) => {
      setLoading(true);
      setError(null);
      try {
        const s = opts?.search !== undefined ? opts.search : searchQuery.trim();
        const mkt = opts?.marketId !== undefined ? opts.marketId : selectedMarketId;
        const prov = opts?.province !== undefined ? opts.province : selectedProvince;

        const [m, st, c, f, i] = await Promise.all([
          api.getPublicMarkets(),
          api.getPublicStats(),
          api.getPublicCompanies({ search: s, market_category_id: mkt, province: prov }),
          api.getPublicFacilities({ search: s, market_category_id: mkt, province: prov }),
          api.getPublicInsights(),
        ]);
        setMarkets(m);
        setStats(st);
        setCompanies(c);
        setFacilities(f);
        setInsights(i);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load public intelligence.');
      } finally {
        setLoading(false);
      }
    },
    [searchQuery, selectedMarketId, selectedProvince]
  );

  useEffect(() => {
    void loadDirectory({ search: '', marketId: '', province: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const provincesList = useMemo(() => {
    const set = new Set<string>();
    companies.forEach((c) => c.headquarters_province && set.add(c.headquarters_province));
    facilities.forEach((f) => f.province && set.add(f.province));
    return Array.from(set).sort();
  }, [companies, facilities]);

  const categoryCountMap = useMemo(() => {
    const map = new Map<string, number>();
    stats?.by_category.forEach((b) => map.set(b.id, b.company_count));
    return map;
  }, [stats]);

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadDirectory();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Strictly 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#overview"
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Indonesia Market Intelligence
          </a>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            <a href="#overview" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Overview
            </a>
            <a href="#sectors" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Sectors
            </a>
            <a href="#directory" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Directory
            </a>
            <a href="#insights" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Insights
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Workspace
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="overview" className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl items-stretch gap-10 px-6 py-12 lg:grid-cols-12 lg:py-16">
          <div className="flex flex-col justify-center lg:col-span-6">
            <p className="text-xs font-semibold tracking-wide text-amber-700">
              PT. Inovasi Teknik Asia
            </p>
            <h1
              className="mt-3 font-bold tracking-tight text-slate-900"
              style={{ fontSize: 'clamp(2.1rem, 3.6vw, 3.15rem)', lineHeight: 1.12, textWrap: 'balance' }}
            >
              National Industrial Company &amp; Facility Intelligence
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
              Centralized, verified profiles of Indonesia&apos;s industrial corporate groups,
              operating subsidiaries, smelters, refineries, power stations, factories, and utility
              infrastructure—backed by traceable primary sources.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <a
                href="#directory"
                className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
              >
                Explore National Directory
                <ArrowRight className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="rounded-md border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                Open Research Workspace
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[260px] overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/hero_indonesia_industry_1797520453997.jpg"
                  alt="Indonesian mineral processing and industrial smelter complex at golden hour"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center bg-gradient-to-br from-slate-900 to-slate-800 p-8 text-center text-white">
                  <Factory className="h-10 w-10 text-amber-400" />
                  <p className="mt-3 text-sm font-semibold">PT. Inovasi Teknik Asia Industrial Intelligence</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Full-width 4-column metric bar below hero split */}
        <div className="border-t border-slate-200 bg-slate-50">
          <div className="mx-auto grid max-w-6xl grid-cols-2 divide-y divide-slate-200 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-6 py-5">
              <p className="text-xs font-medium text-slate-500">Primary Industry Categories</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {markets.length || 6}
              </p>
            </div>
            <div className="px-6 py-5">
              <p className="text-xs font-medium text-slate-500">Verified Public Companies</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {stats?.public_companies ?? companies.length}
              </p>
            </div>
            <div className="px-6 py-5">
              <p className="text-xs font-medium text-slate-500">Verified Plants &amp; Facilities</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {stats?.public_facilities ?? facilities.length}
              </p>
            </div>
            <div className="px-6 py-5">
              <p className="text-xs font-medium text-slate-500">Provinces Covered</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {stats?.provinces_covered ?? provincesList.length}
              </p>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="mx-auto mt-6 max-w-6xl px-6">
          <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        </div>
      )}

      {/* Six Industry Categories */}
      <section id="sectors" className="mx-auto max-w-6xl px-6 py-14">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Six Core Industry Categories
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            One normalized master database spanning all six primary industrial markets in
            Indonesia. Companies operating across multiple sectors remain linked without duplication.
          </p>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {loading && markets.length === 0
            ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-48 animate-pulse rounded-lg border border-slate-200 bg-white p-6" />
              ))
            : markets.map((cat) => (
                <article
                  key={cat.id}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-xs font-semibold text-amber-700">{cat.code}</p>
                      <p className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                        {categoryCountMap.get(cat.id) ?? 0} companies
                      </p>
                    </div>
                    <h3 className="mt-2 text-lg font-bold text-slate-900">{cat.name}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{cat.description}</p>
                  </div>
                  <div className="mt-5 border-t border-slate-100 pt-3 space-y-2.5">
                    <p className="text-xs leading-relaxed text-slate-500">
                      {cat.subsectors.slice(0, 6).map((s) => s.name).join(' · ')}
                    </p>
                    <a
                      href="#directory"
                      onClick={() => {
                        setSelectedMarketId(cat.id);
                        void loadDirectory({ marketId: cat.id });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:text-amber-700"
                    >
                      Filter in directory
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </article>
              ))}
        </div>
      </section>

      {/* Public Verified Directory */}
      <section id="directory" className="border-y border-slate-200 bg-white py-14">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Verified National Company &amp; Facility Directory
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Displays verified, source-traceable industrial companies and operating sites approved
                for external visibility.
              </p>
            </div>

            <form onSubmit={handleFilterSubmit} className="flex flex-wrap items-center gap-2">
              <select
                value={selectedMarketId}
                onChange={(e) => {
                  setSelectedMarketId(e.target.value);
                  void loadDirectory({ marketId: e.target.value });
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
              >
                <option value="">All Market Categories</option>
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} {m.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedProvince}
                onChange={(e) => {
                  setSelectedProvince(e.target.value);
                  void loadDirectory({ province: e.target.value });
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
              >
                <option value="">All Provinces</option>
                {provincesList.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <div className="relative min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Company, commodity, plant..."
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs focus:border-slate-900 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                Apply
              </button>

              {(searchQuery || selectedMarketId || selectedProvince) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedMarketId('');
                    setSelectedProvince('');
                    void loadDirectory({ search: '', marketId: '', province: '' });
                  }}
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                >
                  Reset
                </button>
              )}
            </form>
          </div>

          <div className="mt-6 flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
            <button
              type="button"
              onClick={() => setDirectoryTab('companies')}
              className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                directoryTab === 'companies'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Companies ({companies.length})
            </button>
            <button
              type="button"
              onClick={() => setDirectoryTab('facilities')}
              className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                directoryTab === 'facilities'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Plants &amp; Facilities ({facilities.length})
            </button>
          </div>

          {selectedCompany && (
            <div className="mt-6 rounded-lg border border-slate-300 bg-slate-50 p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs font-semibold text-amber-700">
                    {selectedCompany.company_code || 'COMPANY'} · {selectedCompany.entity_role || 'Operating Company'}
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-slate-900">
                    {selectedCompany.common_name} — {selectedCompany.legal_name}
                  </h3>
                  {selectedCompany.previous_names && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      Former name(s): {selectedCompany.previous_names}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCompany(null)}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Close Profile
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-slate-700">
                {selectedCompany.overview_summary || selectedCompany.business_activities || '—'}
              </p>
              <div className="mt-4 grid gap-3 border-t border-slate-200 pt-3 text-xs text-slate-600 sm:grid-cols-3">
                <div>
                  <span className="font-semibold text-slate-800">Corporate Group: </span>
                  {selectedCompany.corporate_group_name || 'Independent'} ({selectedCompany.country_of_origin || 'Indonesia'})
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Commodities: </span>
                  {selectedCompany.main_commodities || '—'}
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Website: </span>
                  {selectedCompany.website_url ? (
                    <a
                      href={selectedCompany.website_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-amber-700 hover:underline"
                    >
                      {selectedCompany.website_url.replace(/^https?:\/\//, '')}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    '—'
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 overflow-x-auto rounded-lg border border-slate-200">
            {directoryTab === 'companies' ? (
              companies.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No publicly approved company profiles match the current filter.
                </div>
              ) : (
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">ID &amp; Company</th>
                      <th className="px-4 py-3">Group / Ownership</th>
                      <th className="px-4 py-3">Markets &amp; Commodities</th>
                      <th className="px-4 py-3">HQ</th>
                      <th className="px-4 py-3">Facilities</th>
                      <th className="px-4 py-3">Verification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {companies.map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => setSelectedCompany(c)}
                        className="cursor-pointer hover:bg-slate-50/80"
                      >
                        <td className="px-4 py-3.5">
                          <p className="font-mono text-[11px] font-semibold text-amber-700 tabular-nums">
                            {c.company_code || '—'}
                          </p>
                          <p className="font-semibold text-slate-900">{c.common_name}</p>
                          <p className="text-xs text-slate-500">{c.legal_name}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">
                          <p className="font-medium text-slate-800">{c.corporate_group_name || '—'}</p>
                          <p className="text-slate-500">
                            {c.ownership_type || 'Unspecified'} · {c.country_of_origin || 'Indonesia'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 max-w-xs">
                          <p className="font-medium text-slate-800">
                            {c.market_links?.map((m) => m.market_name).join(' · ') || '—'}
                          </p>
                          <p className="mt-0.5 text-slate-500 line-clamp-2">
                            {c.main_commodities || c.business_classification || '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">
                          {[c.headquarters_city, c.headquarters_province].filter(Boolean).join(', ') || '—'}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                          {c.facility_count ?? 0}
                        </td>
                        <td className="px-4 py-3.5">
                          <VerificationLabel status={c.verification_status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : facilities.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No publicly approved facilities match the current filter.
              </div>
            ) : (
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Plant ID &amp; Facility</th>
                    <th className="px-4 py-3">Parent Company</th>
                    <th className="px-4 py-3">Location</th>
                    <th className="px-4 py-3">Products &amp; Technology</th>
                    <th className="px-4 py-3">Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {facilities.map((f) => (
                    <tr key={f.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <p className="font-mono text-[11px] font-semibold text-amber-700 tabular-nums">
                          {f.plant_code || '—'}
                        </p>
                        <p className="font-semibold text-slate-900">{f.name}</p>
                        <p className="text-xs text-slate-500">{f.facility_type_name}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        <p className="font-medium text-slate-900">{f.company_name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{f.company_code || ''}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        <p>{[f.regency_or_city, f.province].filter(Boolean).join(', ')}</p>
                        {f.industrial_estate && (
                          <p className="text-slate-500">{f.industrial_estate}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 max-w-xs">
                        <p className="font-medium text-slate-800">{f.main_products || '—'}</p>
                        <p className="mt-0.5 text-slate-500">
                          {f.capacity_summary || f.process_technology || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <VerificationLabel status={f.verification_status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </section>

      {/* Published Insights & Industrial Context */}
      <section id="insights" className="mx-auto max-w-6xl px-6 py-14">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <div className="h-full min-h-[240px] overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
              {!plantImgFailed ? (
                <img
                  src="/src/assets/images/facility_energy_plant_1797520453719.jpg"
                  alt="Combined cycle power generation and industrial water treatment plant"
                  referrerPolicy="no-referrer"
                  onError={() => setPlantImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full min-h-[240px] items-center justify-center p-6 text-sm text-white">
                  Power Generation &amp; Industrial Utilities Intelligence
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-center lg:col-span-7">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              Published Research Insights
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Curated summaries generated strictly from human-verified records.
            </p>

            <div className="mt-6 divide-y divide-slate-200 border-t border-slate-200">
              {insights.map((ins) => (
                <article key={ins.id} className="py-5">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-amber-700">
                      {ins.market_code || 'SECTOR'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{ins.market_name || 'Industrial Intelligence'}</span>
                  </div>
                  <h3 className="mt-1.5 text-base font-bold text-slate-900">{ins.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {ins.executive_summary}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white py-8 text-xs text-slate-500">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-6 sm:flex-row sm:items-center">
          <p className="font-semibold text-slate-700">
            Indonesia Market Intelligence | PT. Inovasi Teknik Asia
          </p>
          <p>Human-verified industrial records · Jakarta &amp; Nationwide Coverage</p>
        </div>
      </footer>
    </div>
  );
}
