import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapLibreMap,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import { Layers, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  api,
  type AssistantMapCommand,
  type MapFeatureCollection,
  type MapFeatureItem,
  type MarketCategory,
} from '../api';
import { MapDetailPanel } from './MapDetailPanel';

// Ensure MapLibre worker resolves reliably under Vite dev server and production builds
setWorkerUrl('/vendor/maplibre-gl-worker.mjs');

interface IndonesiaMapWorkspaceProps {
  token: string;
  markets: MarketCategory[];
  canWriteCrm: boolean;
  onCrmChanged?: () => void;
  focusCompanyId?: string | null;
  onFocusHandled?: () => void;
  mapCommand?: { seq: number; command: AssistantMapCommand } | null;
  onMapCommandHandled?: () => void;
  onSelectedCompanyChange?: (company: { id: string; name: string } | null) => void;
  onOpenCompanyProfile: (companyId: string) => void;
  onOpenOpportunities: () => void;
}

const INDONESIA_CENTER: [number, number] = [117.5, -2.5];
const INDONESIA_ZOOM = 4.3;
const SOURCE_ID = 'ita-locations';

type BasemapMode = 'voyager' | 'light' | 'street';

function createBasemapStyle(mode: BasemapMode): StyleSpecification {
  const tiles =
    mode === 'voyager'
      ? ['/api/v1/tiles/carto/voyager/{z}/{x}/{y}.png']
      : mode === 'light'
        ? ['/api/v1/tiles/carto/light_all/{z}/{x}/{y}.png']
        : ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'];

  const attribution =
    mode === 'street'
      ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

  return {
    version: 8,
    glyphs: 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf',
    sources: {
      basemap: {
        type: 'raster',
        tiles,
        tileSize: 256,
        attribution,
      },
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: { 'background-color': mode === 'light' ? '#e8eef4' : '#cfe3f5' },
      },
      {
        id: 'basemap-tiles',
        type: 'raster',
        source: 'basemap',
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildPopupHtml(feature: MapFeatureItem): string {
  const p = feature.properties;
  const infoLine = p.capacity_summary
    ? p.capacity_summary
    : p.epc_tier
      ? `EPC ${p.epc_tier} · ${p.operating_status}`
      : `${p.operating_status} · ${p.verification_status}`;

  return `
    <div style="min-width:210px;max-width:260px;">
      <p style="margin:0;font-size:11px;font-weight:600;color:#64748b;">
        ${escapeHtml(p.location_type)} · ${escapeHtml(p.verification_status)}
      </p>
      <p style="margin:3px 0 0;font-size:13px;font-weight:700;color:#0f172a;line-height:1.3;">
        ${escapeHtml(p.company_name)}
      </p>
      <p style="margin:2px 0 0;font-size:12px;color:#334155;line-height:1.35;">
        ${escapeHtml(p.location_name)}
      </p>
      <p style="margin:5px 0 0;font-size:11px;color:#475569;">
        ${escapeHtml(p.market_name)}
      </p>
      <p style="margin:4px 0 0;font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:4px;">
        ${escapeHtml(infoLine)}
      </p>
    </div>
  `;
}

export function IndonesiaMapWorkspace({
  token,
  markets,
  canWriteCrm,
  onCrmChanged,
  focusCompanyId,
  onFocusHandled,
  mapCommand,
  onMapCommandHandled,
  onSelectedCompanyChange,
  onOpenCompanyProfile,
  onOpenOpportunities,
}: IndonesiaMapWorkspaceProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [collection, setCollection] = useState<MapFeatureCollection | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & layers
  const [search, setSearch] = useState('');
  const [marketId, setMarketId] = useState('');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [verification, setVerification] = useState('');
  const [showFacilities, setShowFacilities] = useState(true);
  const [showEpcOffices, setShowEpcOffices] = useState(true);
  const [showHqs, setShowHqs] = useState(true);
  const [capexOnly, setCapexOnly] = useState(false);
  const [crmFilter, setCrmFilter] = useState('');
  const [basemap, setBasemap] = useState<BasemapMode>('voyager');
  const [showLayersPopover, setShowLayersPopover] = useState(false);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);

  // Synchronized selection
  const [selectedFeature, setSelectedFeature] = useState<MapFeatureItem | null>(null);
  const featuresByIdRef = useRef<Map<string, MapFeatureItem>>(new Map());

  const loadFeatures = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getMapFeatures(token);
      setCollection(data);
      const idx = new Map<string, MapFeatureItem>();
      for (const f of data.features) {
        idx.set(f.properties.feature_id, f);
      }
      featuresByIdRef.current = idx;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load map data.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadFeatures();
  }, [loadFeatures]);

  const provinces = useMemo(() => {
    const set = new Set<string>();
    collection?.features.forEach((f) => {
      if (f.properties.province) set.add(f.properties.province);
    });
    return Array.from(set).sort();
  }, [collection]);

  const cities = useMemo(() => {
    const set = new Set<string>();
    collection?.features.forEach((f) => {
      if (province && f.properties.province !== province) return;
      if (f.properties.city) set.add(f.properties.city);
    });
    return Array.from(set).sort();
  }, [collection, province]);

  const filteredGeoJson = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (collection?.features || []).filter((f) => {
      const p = f.properties;
      if (p.location_type === 'Facility' && !showFacilities) return false;
      if (p.location_type === 'EPC Office' && !showEpcOffices) return false;
      if (p.location_type === 'Headquarters' && !showHqs) return false;
      if (capexOnly && p.capex_count === 0) return false;
      if (crmFilter && (p.crm_status || '') !== crmFilter) return false;
      if (marketId && p.market_category_id !== marketId) return false;
      if (province && p.province !== province) return false;
      if (city && p.city !== city) return false;
      if (verification && p.verification_status !== verification) return false;
      if (!q) return true;
      return (
        p.company_name.toLowerCase().includes(q) ||
        p.legal_name.toLowerCase().includes(q) ||
        p.location_name.toLowerCase().includes(q) ||
        p.market_name.toLowerCase().includes(q) ||
        p.province.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        p.facility_type_name.toLowerCase().includes(q)
      );
    });
    return {
      type: 'FeatureCollection' as const,
      features: list,
    };
  }, [collection, search, marketId, province, city, verification, showFacilities, showEpcOffices, showHqs, capexOnly, crmFilter]);

  const countsByType = useMemo(() => {
    let facilities = 0;
    let epcOffices = 0;
    let hqs = 0;
    for (const f of filteredGeoJson.features) {
      if (f.properties.location_type === 'Facility') facilities++;
      else if (f.properties.location_type === 'EPC Office') epcOffices++;
      else hqs++;
    }
    return { facilities, epcOffices, hqs };
  }, [filteredGeoJson]);

  const selectFeatureOnMap = useCallback((feature: MapFeatureItem, fly = true) => {
    setSelectedFeature(feature);
    const map = mapRef.current;
    if (!map) return;

    const [lng, lat] = feature.geometry.coordinates;
    if (fly) {
      map.easeTo({
        center: [lng, lat],
        zoom: Math.max(map.getZoom(), 7.5),
        duration: 450,
      });
    }

    if (popupRef.current) {
      popupRef.current.remove();
    }
    const popup = new Popup({
      offset: 14,
      closeButton: true,
      closeOnClick: false,
      className: 'ita-map-popup',
      maxWidth: '280px',
    })
      .setLngLat([lng, lat])
      .setHTML(buildPopupHtml(feature))
      .addTo(map);

    popup.on('close', () => {
      setSelectedFeature((current) =>
        current?.properties.feature_id === feature.properties.feature_id ? null : current
      );
    });
    popupRef.current = popup;
  }, []);

  const installDataLayers = useCallback(
    (map: MapLibreMap, data: typeof filteredGeoJson, selectedId: string | null) => {
      if (!map.getSource(SOURCE_ID)) {
        map.addSource(SOURCE_ID, {
          type: 'geojson',
          data: data as unknown as Parameters<GeoJSONSource['setData']>[0],
          cluster: true,
          clusterMaxZoom: 10,
          clusterRadius: 44,
        });
      }

      if (!map.getLayer('clusters')) {
        map.addLayer({
          id: 'clusters',
          type: 'circle',
          source: SOURCE_ID,
          filter: ['has', 'point_count'],
          paint: {
            'circle-color': [
              'step',
              ['get', 'point_count'],
              '#0f766e',
              10,
              '#1d4ed8',
              25,
              '#0f172a',
            ],
            'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 25, 25],
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('cluster-count')) {
        map.addLayer({
          id: 'cluster-count',
          type: 'symbol',
          source: SOURCE_ID,
          filter: ['has', 'point_count'],
          layout: {
            'text-field': ['get', 'point_count_abbreviated'],
            'text-font': ['Noto Sans Medium'],
            'text-size': 11,
          },
          paint: {
            'text-color': '#ffffff',
          },
        });
      }

      if (!map.getLayer('unclustered-halo')) {
        map.addLayer({
          id: 'unclustered-halo',
          type: 'circle',
          source: SOURCE_ID,
          filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'feature_id'], selectedId || '']],
          paint: {
            'circle-radius': 15,
            'circle-color': 'rgba(15, 118, 110, 0.18)',
            'circle-stroke-width': 2,
            'circle-stroke-color': '#0f172a',
          },
        });
      }

      if (!map.getLayer('unclustered-point')) {
        map.addLayer({
          id: 'unclustered-point',
          type: 'circle',
          source: SOURCE_ID,
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-color': [
              'match',
              ['get', 'location_type'],
              'Facility',
              '#0f766e',
              'EPC Office',
              '#d97706',
              'Headquarters',
              '#2563eb',
              '#475569',
            ],
            'circle-radius': [
              'match',
              ['get', 'location_type'],
              'Facility',
              7.5,
              6.5,
            ],
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff',
          },
        });
      }
    },
    []
  );

  // Initialize 2D MapLibre GL JS instance strictly once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new MapLibreMap({
      container: mapContainerRef.current,
      style: createBasemapStyle('voyager'),
      center: INDONESIA_CENTER,
      zoom: INDONESIA_ZOOM,
      minZoom: 3.5,
      maxZoom: 16,
      pitch: 0,
      maxPitch: 0,
      bearing: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    });

    // Strictly disable rotation in 2D map
    map.touchZoomRotate.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
    map.addControl(new ScaleControl({ maxWidth: 100, unit: 'metric' }), 'bottom-left');

    map.on('load', () => {
      installDataLayers(map, { type: 'FeatureCollection', features: [] }, null);
      setMapReady(true);
    });

    map.on('click', 'clusters', (e: MapLayerMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, { layers: ['clusters'] });
      const first = features[0];
      if (!first) return;
      const clusterId = first.properties?.cluster_id as number | undefined;
      const src = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
      if (clusterId == null || !src) return;
      src
        .getClusterExpansionZoom(clusterId)
        .then((zoom) => {
          const geom = first.geometry as { type: string; coordinates: [number, number] };
          map.easeTo({
            center: geom.coordinates,
            zoom: Math.min(zoom, 13),
            duration: 350,
          });
        })
        .catch(() => {});
    });

    map.on('click', 'unclustered-point', (e: MapLayerMouseEvent) => {
      const clicked = e.features?.[0];
      if (!clicked) return;
      const fid = String(clicked.properties?.feature_id || '');
      const fullFeature = featuresByIdRef.current.get(fid);
      if (fullFeature) {
        selectFeatureOnMap(fullFeature, false);
      }
    });

    for (const layer of ['clusters', 'unclustered-point']) {
      map.on('mouseenter', layer, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layer, () => {
        map.getCanvas().style.cursor = '';
      });
    }

    mapRef.current = map;

    return () => {
      popupRef.current?.remove();
      popupRef.current = null;
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [installDataLayers, selectFeatureOnMap]);

  // Switch basemap raster tiles cleanly while re-mounting data layers
  const initialBasemapRef = useRef<BasemapMode>('voyager');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || initialBasemapRef.current === basemap) return;
    initialBasemapRef.current = basemap;
    map.setStyle(createBasemapStyle(basemap));
    map.once('styledata', () => {
      installDataLayers(map, filteredGeoJson, selectedFeature?.properties.feature_id || null);
    });
  }, [basemap, mapReady, filteredGeoJson, selectedFeature, installDataLayers]);

  // Update GeoJSON data whenever filters change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
    if (src) {
      src.setData(filteredGeoJson as unknown as Parameters<GeoJSONSource['setData']>[0]);
    }
  }, [filteredGeoJson, mapReady]);

  // Keep selected halo ring synchronized
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer('unclustered-halo')) return;
    map.setFilter('unclustered-halo', [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'feature_id'], selectedFeature?.properties.feature_id || ''],
    ]);
  }, [selectedFeature, mapReady]);

  // Trigger map resize whenever right detail panel opens/closes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const id = window.setTimeout(() => map.resize(), 180);
    return () => window.clearTimeout(id);
  }, [selectedFeature]);

  // Support external navigation ("Show on Map" from CRM Dashboard / Companies)
  useEffect(() => {
    if (!focusCompanyId || !mapReady || !collection) return;
    const match = collection.features.find((f) => f.properties.company_id === focusCompanyId);
    if (match) {
      selectFeatureOnMap(match, true);
    }
    onFocusHandled?.();
  }, [focusCompanyId, mapReady, collection, selectFeatureOnMap, onFocusHandled]);

  // Report active marker company context to the Global AI Assistant
  useEffect(() => {
    if (selectedFeature) {
      onSelectedCompanyChange?.({
        id: selectedFeature.properties.company_id,
        name: selectedFeature.properties.company_name,
      });
    } else {
      onSelectedCompanyChange?.(null);
    }
  }, [selectedFeature, onSelectedCompanyChange]);

  // Apply commands emitted by the Global AI Business Assistant
  useEffect(() => {
    if (!mapCommand || !mapReady || !collection) return;
    const cmd = mapCommand.command;

    if (cmd.type === 'reset') {
      setSearch('');
      setMarketId('');
      setProvince('');
      setCity('');
      setVerification('');
      setCapexOnly(false);
      setCrmFilter('');
      setShowFacilities(true);
      setShowEpcOffices(true);
      setShowHqs(true);
      mapRef.current?.easeTo({ center: INDONESIA_CENTER, zoom: INDONESIA_ZOOM, duration: 450 });
    } else if (cmd.type === 'focus' && cmd.company_id) {
      const match = collection.features.find((f) => f.properties.company_id === cmd.company_id);
      if (match) selectFeatureOnMap(match, true);
    } else if (cmd.type === 'filter') {
      setSearch(cmd.search || '');
      setMarketId(cmd.market_category_id || '');
      setProvince(cmd.province || '');
      setCity('');
      setVerification(cmd.verification_status || '');
      setCrmFilter(cmd.crm_filter || '');
      setCapexOnly(Boolean(cmd.capex_only));
      setShowFacilities(true);
      setShowEpcOffices(true);
      setShowHqs(true);
      mapRef.current?.easeTo({ center: INDONESIA_CENTER, zoom: INDONESIA_ZOOM, duration: 450 });
    }

    onMapCommandHandled?.();
  }, [mapCommand, mapReady, collection, selectFeatureOnMap, onMapCommandHandled]);

  const handleClosePanel = () => {
    popupRef.current?.remove();
    popupRef.current = null;
    setSelectedFeature(null);
  };

  const handleResetView = () => {
    mapRef.current?.easeTo({
      center: INDONESIA_CENTER,
      zoom: INDONESIA_ZOOM,
      duration: 450,
    });
  };

  const clearFilters = () => {
    setSearch('');
    setMarketId('');
    setProvince('');
    setCity('');
    setVerification('');
    setCapexOnly(false);
    setCrmFilter('');
    setShowFacilities(true);
    setShowEpcOffices(true);
    setShowHqs(true);
  };

  return (
    <div className="relative flex h-[calc(100vh-3.5rem)] w-full flex-col overflow-hidden lg:flex-row">
      {/* Main 2D Map Area */}
      <div className="relative flex-1 min-w-0 min-h-[420px]">
        <div ref={mapContainerRef} className="h-full w-full" />

        {/* Top Floating Search & Filter Toolbar */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
            <div className="relative min-w-[180px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search company, site, city..."
                className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowFiltersMobile((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 md:hidden"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filters
            </button>

            <div className={`${showFiltersMobile ? 'flex' : 'hidden'} flex-wrap items-center gap-2 md:flex`}>
              <select
                value={marketId}
                onChange={(e) => setMarketId(e.target.value)}
                aria-label="Filter by industry"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
              >
                <option value="">All industries</option>
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} · {m.name}
                  </option>
                ))}
              </select>

              <select
                value={province}
                onChange={(e) => {
                  setProvince(e.target.value);
                  setCity('');
                }}
                aria-label="Filter by province"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
              >
                <option value="">All provinces</option>
                {provinces.map((prov) => (
                  <option key={prov} value={prov}>
                    {prov}
                  </option>
                ))}
              </select>

              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                aria-label="Filter by city"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
              >
                <option value="">All cities</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={verification}
                onChange={(e) => setVerification(e.target.value)}
                aria-label="Filter by verification status"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
              >
                <option value="">All status</option>
                <option value="Verified">Verified</option>
                <option value="Indicated">Indicated</option>
                <option value="To Verify">To Verify</option>
                <option value="Outdated">Outdated</option>
                <option value="Conflicting">Conflicting</option>
              </select>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowLayersPopover((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Layers
                </button>

                {showLayersPopover && (
                  <div className="absolute right-0 mt-1.5 w-56 rounded-lg border border-slate-200 bg-white p-3 shadow-lg z-20 space-y-2.5 text-xs">
                    <p className="font-bold text-slate-900">Visible Layers</p>
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showFacilities}
                        onChange={(e) => setShowFacilities(e.target.checked)}
                      />
                      Industrial Facilities
                    </label>
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showEpcOffices}
                        onChange={(e) => setShowEpcOffices(e.target.checked)}
                      />
                      EPC Offices (city ref)
                    </label>
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showHqs}
                        onChange={(e) => setShowHqs(e.target.checked)}
                      />
                      Company HQs (city ref)
                    </label>
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={capexOnly}
                        onChange={(e) => setCapexOnly(e.target.checked)}
                      />
                      CAPEX projects only
                    </label>

                    <div className="border-t border-slate-200 pt-2.5">
                      <p className="mb-1.5 font-bold text-slate-900">CRM Filter</p>
                      <select
                        value={crmFilter}
                        onChange={(e) => setCrmFilter(e.target.value)}
                        className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700"
                      >
                        <option value="">All accounts</option>
                        <option value="Customer">Customers only</option>
                        <option value="Prospect">Prospects only</option>
                        <option value="Partner">Partners only</option>
                      </select>
                    </div>

                    <div className="border-t border-slate-200 pt-2.5">
                      <p className="mb-1.5 font-bold text-slate-900">Basemap</p>
                      <div className="grid grid-cols-3 gap-1 bg-slate-100 p-0.5 rounded-md">
                        {(
                          [
                            { id: 'voyager', label: 'Color' },
                            { id: 'light', label: 'Light' },
                            { id: 'street', label: 'Street' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setBasemap(opt.id)}
                            className={`rounded py-1 text-[11px] font-semibold ${
                              basemap === opt.id
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={clearFilters}
                      className="w-full rounded-md border border-slate-200 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Reset all filters
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleResetView}
                title="Reset map view to Indonesia"
                aria-label="Reset map view to Indonesia"
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="pointer-events-auto rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 shadow-sm w-fit">
              {error}
            </div>
          )}
        </div>

        {/* Bottom-left compact Legend (hidden on mobile while bottom sheet is open) */}
        <div
          className={`absolute bottom-8 left-3 z-10 rounded-lg border border-slate-200 bg-white/95 px-3 py-2.5 text-[11px] text-slate-700 shadow-sm backdrop-blur ${
            selectedFeature ? 'hidden lg:block' : 'block'
          }`}
        >
          <p className="font-bold text-slate-900 mb-1.5">
            {loading ? 'Loading map...' : `${filteredGeoJson.features.length} Mapped Locations`}
          </p>
          <div className="space-y-1 tabular-nums">
            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-teal-700 border border-white ring-1 ring-slate-300" />
                Industrial Facilities
              </span>
              <span className="font-mono text-slate-500">{countsByType.facilities}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600 border border-white ring-1 ring-slate-300" />
                EPC Offices (city ref)
              </span>
              <span className="font-mono text-slate-500">{countsByType.epcOffices}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-blue-600 border border-white ring-1 ring-slate-300" />
                Company HQs (city ref)
              </span>
              <span className="font-mono text-slate-500">{countsByType.hqs}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Synchronized Right-Side Detail Panel */}
      {selectedFeature && (
        <div className="absolute inset-x-0 bottom-0 z-30 h-[58%] lg:static lg:h-full lg:w-[410px] shadow-xl lg:shadow-none">
          <MapDetailPanel
            token={token}
            feature={selectedFeature}
            canWriteCrm={canWriteCrm}
            onCrmChanged={() => {
              void loadFeatures();
              onCrmChanged?.();
            }}
            onClose={handleClosePanel}
            onOpenCompanyProfile={onOpenCompanyProfile}
            onOpenOpportunities={onOpenOpportunities}
          />
        </div>
      )}
    </div>
  );
}
