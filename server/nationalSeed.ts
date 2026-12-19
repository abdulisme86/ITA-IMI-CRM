import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { normalizeCompanyName } from './normalization.ts';

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

function addColumnIfMissing(db: DatabaseSync, table: string, column: string, definition: string): void {
  if (!hasColumn(db, table, column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function allocateNextCompanyCode(db: DatabaseSync): string {
  const rows = db.prepare('SELECT company_code FROM companies WHERE company_code IS NOT NULL').all() as Array<{
    company_code: string;
  }>;
  let maxNum = 0;
  for (const r of rows) {
    const n = Number(r.company_code.replace(/\D+/g, ''));
    if (Number.isFinite(n) && n > maxNum) maxNum = n;
  }
  return `CMP-${String(maxNum + 1).padStart(4, '0')}`;
}

export function allocateNextPlantCode(db: DatabaseSync): string {
  const rows = db.prepare('SELECT plant_code FROM facilities WHERE plant_code IS NOT NULL').all() as Array<{
    plant_code: string;
  }>;
  let maxNum = 0;
  for (const r of rows) {
    const n = Number(r.plant_code.replace(/\D+/g, ''));
    if (Number.isFinite(n) && n > maxNum) maxNum = n;
  }
  return `PLT-${String(maxNum + 1).padStart(4, '0')}`;
}

export function applyIncrementalMigrations(db: DatabaseSync): void {
  // 1. Expand companies table non-destructively
  addColumnIfMissing(db, 'companies', 'company_code', 'TEXT');
  addColumnIfMissing(db, 'companies', 'normalized_name', 'TEXT');
  addColumnIfMissing(db, 'companies', 'previous_names', 'TEXT');
  addColumnIfMissing(db, 'companies', 'parent_company_id', 'TEXT REFERENCES companies(id) ON DELETE SET NULL');
  addColumnIfMissing(db, 'companies', 'entity_role', "TEXT NOT NULL DEFAULT 'Operating Company'");
  addColumnIfMissing(db, 'companies', 'country_of_origin', "TEXT DEFAULT 'Indonesia'");
  addColumnIfMissing(db, 'companies', 'business_classification', 'TEXT');
  addColumnIfMissing(db, 'companies', 'main_commodities', 'TEXT');
  addColumnIfMissing(db, 'companies', 'business_activities', 'TEXT');
  addColumnIfMissing(db, 'companies', 'analyst_notes', 'TEXT');
  addColumnIfMissing(db, 'companies', 'research_date', 'TEXT');

  // 2. Expand facilities table non-destructively
  addColumnIfMissing(db, 'facilities', 'plant_code', 'TEXT');
  addColumnIfMissing(db, 'facilities', 'operator_company_id', 'TEXT REFERENCES companies(id) ON DELETE SET NULL');
  addColumnIfMissing(db, 'facilities', 'full_address', 'TEXT');
  addColumnIfMissing(db, 'facilities', 'latitude', 'REAL');
  addColumnIfMissing(db, 'facilities', 'longitude', 'REAL');
  addColumnIfMissing(db, 'facilities', 'main_products', 'TEXT');
  addColumnIfMissing(db, 'facilities', 'installed_lines', 'TEXT');
  addColumnIfMissing(db, 'facilities', 'process_technology', 'TEXT');
  addColumnIfMissing(db, 'facilities', 'utilities_systems', 'TEXT');
  addColumnIfMissing(db, 'facilities', 'technical_notes', 'TEXT');
  addColumnIfMissing(db, 'facilities', 'analyst_notes', 'TEXT');
  addColumnIfMissing(db, 'facilities', 'research_date', 'TEXT');

  // 3. New relational tables for aliases, corporate group relationships & source links
  db.exec(`
    CREATE TABLE IF NOT EXISTS company_aliases (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      alias_name TEXT NOT NULL,
      normalized_alias TEXT NOT NULL,
      alias_type TEXT NOT NULL DEFAULT 'Former Name'
        CHECK (alias_type IN ('Former Name', 'Abbreviation', 'Brand', 'Group Alias')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (company_id, alias_name)
    );

    CREATE TABLE IF NOT EXISTS corporate_relationships (
      id TEXT PRIMARY KEY,
      parent_company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      child_company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      relationship_type TEXT NOT NULL
        CHECK (relationship_type IN (
          'Parent-Subsidiary',
          'Joint Venture',
          'Asset Owner-Operator',
          'Industrial Estate Tenant',
          'Operating Affiliate'
        )),
      ownership_pct REAL CHECK (ownership_pct IS NULL OR (ownership_pct >= 0 AND ownership_pct <= 100)),
      notes TEXT,
      verification_status TEXT NOT NULL DEFAULT 'Indicated'
        CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (parent_company_id != child_company_id),
      UNIQUE (parent_company_id, child_company_id, relationship_type)
    );

    CREATE TABLE IF NOT EXISTS entity_source_links (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL CHECK (entity_type IN ('company', 'facility', 'capex_project', 'opex_need')),
      entity_id TEXT NOT NULL,
      source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      research_date TEXT NOT NULL DEFAULT (date('now')),
      analyst_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (entity_type, entity_id, source_id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_company_code ON companies (company_code) WHERE company_code IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_companies_normalized_name ON companies (normalized_name);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_facilities_plant_code ON facilities (plant_code) WHERE plant_code IS NOT NULL;
  `);

  // 4. Backfill company_code, normalized_name, and plant_code for existing records without overwriting
  const existingCompanies = db
    .prepare('SELECT id, legal_name, common_name, company_code, normalized_name FROM companies ORDER BY created_at ASC')
    .all() as Array<{ id: string; legal_name: string; common_name: string; company_code: string | null; normalized_name: string | null }>;

  let compSeq = 1;
  for (const c of existingCompanies) {
    if (c.company_code) {
      const n = Number(c.company_code.replace(/\D+/g, ''));
      if (Number.isFinite(n) && n >= compSeq) compSeq = n + 1;
    }
  }
  for (const c of existingCompanies) {
    if (!c.company_code) {
      const code = `CMP-${String(compSeq++).padStart(4, '0')}`;
      db.prepare('UPDATE companies SET company_code = ? WHERE id = ?').run(code, c.id);
    }
    if (!c.normalized_name) {
      db.prepare('UPDATE companies SET normalized_name = ? WHERE id = ?').run(
        normalizeCompanyName(c.legal_name || c.common_name),
        c.id
      );
    }
  }

  const existingFacilities = db
    .prepare('SELECT id, plant_code FROM facilities ORDER BY created_at ASC')
    .all() as Array<{ id: string; plant_code: string | null }>;

  let plantSeq = 1;
  for (const f of existingFacilities) {
    if (f.plant_code) {
      const n = Number(f.plant_code.replace(/\D+/g, ''));
      if (Number.isFinite(n) && n >= plantSeq) plantSeq = n + 1;
    }
  }
  for (const f of existingFacilities) {
    if (!f.plant_code) {
      const code = `PLT-${String(plantSeq++).padStart(4, '0')}`;
      db.prepare('UPDATE facilities SET plant_code = ? WHERE id = ?').run(code, f.id);
    }
  }
}

export function seedNationalIndustrialDatabase(db: DatabaseSync): void {
  // 1. Expand subsectors across all 6 market categories cleanly (idempotent)
  const extraSubsectors: Array<[string, string, string, string, string]> = [
    ['sub-01-05', 'mkt-01', 'SUB-01-05', 'Coal Mining', 'coal-mining'],
    ['sub-01-06', 'mkt-01', 'SUB-01-06', 'Nickel Mining & Processing', 'nickel-mining-and-processing'],
    ['sub-01-07', 'mkt-01', 'SUB-01-07', 'Gold & Copper Mining', 'gold-and-copper-mining'],
    ['sub-01-08', 'mkt-01', 'SUB-01-08', 'Tin, Bauxite, Alumina & Aluminium', 'tin-bauxite-alumina-aluminium'],
    ['sub-01-09', 'mkt-01', 'SUB-01-09', 'Iron Ore & Steel Raw Materials', 'iron-ore-steel-raw-materials'],
    ['sub-01-10', 'mkt-01', 'SUB-01-10', 'Other Strategic & Industrial Minerals', 'other-strategic-minerals'],

    ['sub-02-05', 'mkt-02', 'SUB-02-05', 'Coal-Fired Power Plants', 'coal-fired-power-plants'],
    ['sub-02-06', 'mkt-02', 'SUB-02-06', 'Gas-Fired Power Plants', 'gas-fired-power-plants'],
    ['sub-02-07', 'mkt-02', 'SUB-02-07', 'Geothermal Power Plants', 'geothermal-power-plants'],
    ['sub-02-08', 'mkt-02', 'SUB-02-08', 'Hydropower', 'hydropower'],
    ['sub-02-09', 'mkt-02', 'SUB-02-09', 'Battery Energy Storage Systems', 'battery-energy-storage-systems'],
    ['sub-02-10', 'mkt-02', 'SUB-02-10', 'Waste Heat Recovery', 'waste-heat-recovery'],

    ['sub-03-05', 'mkt-03', 'SUB-03-05', 'Onshore & Offshore Operations', 'onshore-offshore-operations'],
    ['sub-03-06', 'mkt-03', 'SUB-03-06', 'Gas Processing', 'gas-processing'],
    ['sub-03-07', 'mkt-03', 'SUB-03-07', 'LNG & LPG Facilities', 'lng-and-lpg-facilities'],
    ['sub-03-08', 'mkt-03', 'SUB-03-08', 'Oil Refineries', 'oil-refineries'],
    ['sub-03-09', 'mkt-03', 'SUB-03-09', 'Pipelines & Terminals', 'pipelines-and-terminals'],
    ['sub-03-10', 'mkt-03', 'SUB-03-10', 'Oil & Gas Storage and Distribution', 'oil-gas-storage-distribution'],

    ['sub-04-06', 'mkt-04', 'SUB-04-06', 'Metal Processing & Fabrication', 'metal-processing-fabrication'],
    ['sub-04-07', 'mkt-04', 'SUB-04-07', 'Glass & Ceramics', 'glass-and-ceramics'],
    ['sub-04-08', 'mkt-04', 'SUB-04-08', 'Refractory Manufacturing', 'refractory-manufacturing'],
    ['sub-04-09', 'mkt-04', 'SUB-04-09', 'Industrial Minerals Processing', 'industrial-minerals-processing'],

    ['sub-05-06', 'mkt-05', 'SUB-05-06', 'Palm Oil & Oleochemicals', 'palm-oil-and-oleochemicals'],
    ['sub-05-07', 'mkt-05', 'SUB-05-07', 'Sugar & Ethanol', 'sugar-and-ethanol'],
    ['sub-05-08', 'mkt-05', 'SUB-05-08', 'Textile & Fiber Manufacturing', 'textile-and-fiber'],

    ['sub-06-06', 'mkt-06', 'SUB-06-06', 'Waste Management', 'waste-management'],
    ['sub-06-07', 'mkt-06', 'SUB-06-07', 'Ports & Marine Infrastructure', 'ports-marine-infrastructure'],
    ['sub-06-08', 'mkt-06', 'SUB-06-08', 'Bulk Material Handling Terminals', 'bulk-material-handling-terminals'],
    ['sub-06-09', 'mkt-06', 'SUB-06-09', 'Industrial Estates & Infrastructure', 'industrial-estates-infrastructure'],
  ];
  const insertSub = db.prepare(
    'INSERT OR IGNORE INTO subsectors (id, market_category_id, code, name, slug) VALUES (?, ?, ?, ?, ?)'
  );
  for (const row of extraSubsectors) {
    insertSub.run(...row);
  }

  // 2. Ensure all requested facility types exist
  const extraFacilityTypes: Array<[string, string, string]> = [
    ['ft-hq', 'FT-HQ', 'Headquarters'],
    ['ft-plant', 'FT-PLANT', 'Operational Plant'],
    ['ft-terminal', 'FT-TERMINAL', 'Port / Bulk Terminal'],
    ['ft-warehouse', 'FT-WAREHOUSE', 'Warehouse / Storage'],
    ['ft-estate', 'FT-ESTATE', 'Industrial Estate'],
    ['ft-geothermal', 'FT-GEOTHERMAL', 'Geothermal Power Station'],
    ['ft-lng', 'FT-LNG', 'LNG / Gas Processing Facility'],
  ];
  const insertFt = db.prepare('INSERT OR IGNORE INTO facility_types (id, code, name) VALUES (?, ?, ?)');
  for (const row of extraFacilityTypes) {
    insertFt.run(...row);
  }

  // Check if national expansion seed already applied (check for comp-mind-id)
  const alreadyExpanded = db.prepare('SELECT id FROM companies WHERE id = ?').get('comp-mind-id');
  if (alreadyExpanded) return;

  const researchDate = '2026-12-18';
  const reviewerId = 'usr-reviewer-01';

  // Non-destructively enrich existing 4 seeded companies with expanded metadata
  db.prepare(`
    UPDATE companies SET
      previous_names = COALESCE(previous_names, 'PT International Nickel Indonesia Tbk (PT Inco)'),
      country_of_origin = 'Indonesia / Multinational JV',
      business_classification = 'Nickel Ore Mining & Matte Smelting',
      main_commodities = 'Nickel in Matte, Mixed Hydroxide Precipitate (MHP)',
      business_activities = 'Integrated laterite nickel mining, pyrometallurgical RKEF smelting, captive hydropower, and HPAL expansions.',
      research_date = ?,
      analyst_notes = 'Core Indonesian nickel producer; MIND ID became largest shareholder in 2024.'
    WHERE id = 'comp-vale-id'
  `).run(researchDate);

  db.prepare(`
    UPDATE companies SET
      previous_names = COALESCE(previous_names, 'PT Chandra Asri Petrochemical Tbk'),
      country_of_origin = 'Indonesia',
      business_classification = 'Integrated Petrochemicals & Industrial Infrastructure',
      main_commodities = 'Ethylene, Propylene, Polyethylene, Polypropylene, Styrene Monomer',
      business_activities = 'Naphtha cracking, polymer manufacturing, industrial water, power, and jetty/storage infrastructure.',
      research_date = ?,
      analyst_notes = 'Flagship Indonesian petrochemical complex expanding into industrial infrastructure and chlor-alkali.'
    WHERE id = 'comp-chandra-asri'
  `).run(researchDate);

  db.prepare(`
    UPDATE companies SET
      previous_names = COALESCE(previous_names, 'PT Semen Gresik (Persero) Tbk'),
      country_of_origin = 'Indonesia',
      business_classification = 'Cement & Building Materials Manufacturing',
      main_commodities = 'Clinker, Portland Cement, Ready-Mix Concrete, Aggregates',
      business_activities = 'Integrated cement manufacturing, grinding stations, alternative fuel co-processing, and waste heat recovery.',
      research_date = ?,
      analyst_notes = 'State-owned cement holding operating across Java, Sumatra, and Sulawesi.'
    WHERE id = 'comp-semen-ind'
  `).run(researchDate);

  // Enrich existing 3 facilities with coordinates & technical metadata
  db.prepare(`
    UPDATE facilities SET
      latitude = -2.525, longitude = 121.351,
      main_products = 'Nickel in Matte',
      installed_lines = '4 Rotary Kilns, 4 Electric Smelting Furnaces',
      process_technology = 'Rotary Kiln-Electric Furnace (RKEF)',
      utilities_systems = 'Captive Hydroelectric Plants (Larona, Balambano, Karebbe)',
      research_date = ?
    WHERE id = 'fac-sorowako'
  `).run(researchDate);

  db.prepare(`
    UPDATE facilities SET
      latitude = -6.017, longitude = 105.951,
      main_products = 'Ethylene, Propylene, PE, PP, Butadiene',
      installed_lines = 'Naphtha Cracker + Polymer Trains',
      process_technology = 'Steam Cracking & Polymerization',
      utilities_systems = 'Captive Cogeneration, Demineralized Water, Wastewater Treatment, Marine Jetty',
      research_date = ?
    WHERE id = 'fac-cilegon-cap'
  `).run(researchDate);

  db.prepare(`
    UPDATE facilities SET
      latitude = -6.854, longitude = 111.964,
      main_products = 'Clinker & Portland Cement',
      installed_lines = 'Tuban I–IV Dry Process Kilns',
      process_technology = 'Dry Preheater-Precalciner Rotary Kiln + WHR',
      utilities_systems = 'Waste Heat Recovery Power Generation (~30 MW class), Baghouse Dust Collectors',
      research_date = ?
    WHERE id = 'fac-tuban-sig'
  `).run(researchDate);

  // Researched National Industrial Company Master Dataset across all 6 categories
  const companiesData: Array<{
    id: string;
    code: string;
    legal: string;
    common: string;
    slug: string;
    prev?: string;
    parentId?: string;
    group: string;
    role: string;
    ownership: string;
    origin: string;
    classification: string;
    commodities: string;
    activities: string;
    province: string;
    city: string;
    website: string;
    summary: string;
    opStatus: string;
    verif: 'Verified' | 'Indicated' | 'To Verify';
    pub: number;
    notes: string;
    links: Array<[string, string | null, number]>;
    source: { url: string; pub: string; title: string; type: string; date?: string };
  }> = [
    {
      id: 'comp-mind-id',
      code: 'CMP-0005',
      legal: 'PT Mineral Industri Indonesia (Persero)',
      common: 'MIND ID',
      slug: 'pt-mineral-industri-indonesia-persero',
      prev: 'PT Indonesia Asahan Aluminium (Persero) [Holding role separated 2023]',
      group: 'MIND ID Group',
      role: 'Parent / Holding',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Mining State-Owned Holding Company',
      commodities: 'Copper, Gold, Nickel, Aluminium, Coal, Tin',
      activities: 'Strategic holding overseeing Indonesia national mining and downstream mineral smelting companies.',
      province: 'DKI Jakarta',
      city: 'Central Jakarta',
      website: 'https://mind.id',
      summary: 'Indonesia state-owned mining industry holding company consolidating national mining and downstream processing assets.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Holding parent of Freeport Indonesia, ANTAM, Bukit Asam, Timah, and INALUM.',
      links: [['mkt-01', 'sub-01-02', 1]],
      source: { url: 'https://mind.id', pub: 'MIND ID', title: 'Corporate Profile & Member Companies', type: 'Corporate Filing' },
    },
    {
      id: 'comp-freeport-id',
      code: 'CMP-0006',
      legal: 'PT Freeport Indonesia',
      common: 'Freeport Indonesia',
      slug: 'pt-freeport-indonesia',
      parentId: 'comp-mind-id',
      group: 'MIND ID Group',
      role: 'Subsidiary',
      ownership: 'Joint Venture',
      origin: 'Indonesia / United States',
      classification: 'Copper & Gold Mining and Smelting',
      commodities: 'Copper Concentrate, Copper Cathode, Gold, Silver, Sulfuric Acid',
      activities: 'Underground block-caving mining in Central Papua and copper smelting/refining in Gresik, East Java.',
      province: 'DKI Jakarta',
      city: 'South Jakarta',
      website: 'https://ptfi.co.id',
      summary: 'Major copper and gold producer operating Grasberg underground mines and the Manyar copper smelter complex in Gresik.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: '51.23% owned by MIND ID / Inalum; operates both Papua mining and East Java smelting.',
      links: [['mkt-01', 'sub-01-07', 1], ['mkt-01', 'sub-01-03', 0]],
      source: { url: 'https://ptfi.co.id', pub: 'PT Freeport Indonesia', title: 'Operations & Manyar Smelter Disclosures', type: 'Annual Report' },
    },
    {
      id: 'comp-antam',
      code: 'CMP-0007',
      legal: 'PT Aneka Tambang Tbk',
      common: 'ANTAM',
      slug: 'pt-aneka-tambang-tbk',
      parentId: 'comp-mind-id',
      group: 'MIND ID Group',
      role: 'Subsidiary',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Diversified Metals Mining & Refining',
      commodities: 'Ferronickel, Nickel Ore, Gold, Silver, Bauxite, Alumina',
      activities: 'Nickel mining and ferronickel smelting, precious metals refining, and bauxite/alumina development.',
      province: 'DKI Jakarta',
      city: 'South Jakarta',
      website: 'https://www.antam.com',
      summary: 'Publicly listed MIND ID subsidiary operating ferronickel smelters, gold mines, and Logam Mulia refinery.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: ANTM. Operates Pomalaa, East Halmahera, Pongkor, and Tayan.',
      links: [['mkt-01', 'sub-01-06', 1], ['mkt-01', 'sub-01-08', 0]],
      source: { url: 'https://www.antam.com', pub: 'PT Aneka Tambang Tbk', title: 'IDX Annual Report & Operations', type: 'Annual Report' },
    },
    {
      id: 'comp-ptba',
      code: 'CMP-0008',
      legal: 'PT Bukit Asam Tbk',
      common: 'Bukit Asam',
      slug: 'pt-bukit-asam-tbk',
      parentId: 'comp-mind-id',
      group: 'MIND ID Group',
      role: 'Subsidiary',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Coal Mining, Terminals & Power Generation',
      commodities: 'Thermal Coal, Coal Handling & Port Services',
      activities: 'Open-pit coal mining in South Sumatra, rail-to-port coal terminals, and mine-mouth power generation.',
      province: 'South Sumatra',
      city: 'Muara Enim',
      website: 'https://www.ptba.co.id',
      summary: 'Major Indonesian thermal coal producer with dedicated port terminals in Tarahan and Kertapati.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: PTBA. Spans Mining & Minerals plus Bulk Material Handling Terminals.',
      links: [['mkt-01', 'sub-01-05', 1], ['mkt-06', 'sub-06-08', 0], ['mkt-02', 'sub-02-05', 0]],
      source: { url: 'https://www.ptba.co.id', pub: 'PT Bukit Asam Tbk', title: 'Annual Operations & Terminal Profile', type: 'Annual Report' },
    },
    {
      id: 'comp-inalum',
      code: 'CMP-0009',
      legal: 'PT Indonesia Asahan Aluminium',
      common: 'INALUM',
      slug: 'pt-indonesia-asahan-aluminium',
      parentId: 'comp-mind-id',
      group: 'MIND ID Group',
      role: 'Subsidiary',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Primary Aluminium Smelting & Captive Hydro',
      commodities: 'Aluminium Ingot, Billet, Alloy',
      activities: 'Primary aluminium smelting in Kuala Tanjung powered by captive Asahan river hydroelectric stations.',
      province: 'North Sumatra',
      city: 'Batu Bara',
      website: 'https://www.inalum.id',
      summary: 'Indonesia sole primary aluminium smelter operator utilizing Siguragura and Tangga hydroelectric power plants.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Operates smelting + captive hydropower generation.',
      links: [['mkt-01', 'sub-01-08', 1], ['mkt-02', 'sub-02-08', 0]],
      source: { url: 'https://www.inalum.id', pub: 'PT INALUM', title: 'Kuala Tanjung Smelter & Hydro Facilities', type: 'Corporate Filing' },
    },
    {
      id: 'comp-amman',
      code: 'CMP-0010',
      legal: 'PT Amman Mineral Internasional Tbk',
      common: 'Amman Mineral',
      slug: 'pt-amman-mineral-internasional-tbk',
      prev: 'PT Newmont Nusa Tenggara (Operating Subsidiary predecessor)',
      group: 'Amman Mineral Group',
      role: 'Parent / Holding',
      ownership: 'Publicly Listed',
      origin: 'Indonesia',
      classification: 'Copper & Gold Mining and Smelting',
      commodities: 'Copper Concentrate, Copper Cathode, Gold, Silver',
      activities: 'Large-scale open-pit copper-gold mining and integrated copper smelter operations in West Sumbawa.',
      province: 'DKI Jakarta',
      city: 'South Jakarta',
      website: 'https://www.amman.co.id',
      summary: 'IDX-listed copper and gold mining group operating Batu Hijau mine and Sumbawa copper smelter.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: AMMN. Major private copper-gold producer in NTB.',
      links: [['mkt-01', 'sub-01-07', 1], ['mkt-01', 'sub-01-03', 0]],
      source: { url: 'https://www.amman.co.id', pub: 'Amman Mineral', title: 'IDX Filings & Batu Hijau / Smelter Overview', type: 'Annual Report' },
    },
    {
      id: 'comp-harita-tbp',
      code: 'CMP-0011',
      legal: 'PT Trimegah Bangun Persada Tbk',
      common: 'Harita Nickel',
      slug: 'pt-trimegah-bangun-persada-tbk',
      group: 'Harita Group',
      role: 'Operating Company',
      ownership: 'Publicly Listed',
      origin: 'Indonesia',
      classification: 'Integrated Nickel Mining, RKEF & HPAL',
      commodities: 'Ferronickel, Mixed Hydroxide Precipitate (MHP), Nickel Sulfate',
      activities: 'Integrated nickel mining, RKEF smelting, and High-Pressure Acid Leach (HPAL) battery material refining on Obi Island.',
      province: 'North Maluku',
      city: 'South Halmahera',
      website: 'https://www.haritanickel.com',
      summary: 'Integrated nickel mining and battery-grade HPAL/RKEF processing complex on Obi Island.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: NCKL. High industrial water, acid plant, and tailings utility intensity.',
      links: [['mkt-01', 'sub-01-06', 1], ['mkt-01', 'sub-01-04', 0]],
      source: { url: 'https://www.haritanickel.com', pub: 'Harita Nickel', title: 'Obi Island Integrated Operations Disclosure', type: 'Annual Report' },
    },
    {
      id: 'comp-pln',
      code: 'CMP-0012',
      legal: 'PT PLN (Persero)',
      common: 'PLN',
      slug: 'pt-pln-persero',
      group: 'PLN Group',
      role: 'Parent / Holding',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'National Electric Utility & Power Holding',
      commodities: 'Electricity Generation, Transmission, Distribution',
      activities: 'National state electricity company overseeing power generation subholdings and grid infrastructure.',
      province: 'DKI Jakarta',
      city: 'South Jakarta',
      website: 'https://web.pln.co.id',
      summary: 'Indonesia national electricity utility holding company.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Parent of PLN Indonesia Power and PLN Nusantara Power.',
      links: [['mkt-02', 'sub-02-01', 1], ['mkt-02', 'sub-02-03', 0]],
      source: { url: 'https://web.pln.co.id', pub: 'PT PLN (Persero)', title: 'PLN Sustainability & Generation Holding Structure', type: 'Annual Report' },
    },
    {
      id: 'comp-pln-ip',
      code: 'CMP-0013',
      legal: 'PT PLN Indonesia Power',
      common: 'PLN Indonesia Power',
      slug: 'pt-pln-indonesia-power',
      prev: 'PT Indonesia Power',
      parentId: 'comp-pln',
      group: 'PLN Group',
      role: 'Subsidiary',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Power Generation Subholding',
      commodities: 'Thermal, Combined-Cycle, Hydro & Geothermal Power',
      activities: 'Operates utility-scale coal, gas combined-cycle, and renewable power stations across Indonesia.',
      province: 'DKI Jakarta',
      city: 'South Jakarta',
      website: 'https://www.plnindonesiapower.co.id',
      summary: 'PLN generation subholding managing Suralaya, Priok, Saguling, and multiple regional power stations.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Key buyer for boiler/turbine maintenance, water treatment, and flue gas systems.',
      links: [['mkt-02', 'sub-02-05', 1], ['mkt-02', 'sub-02-06', 0]],
      source: { url: 'https://www.plnindonesiapower.co.id', pub: 'PLN Indonesia Power', title: 'Generation Fleet Directory', type: 'Corporate Filing' },
    },
    {
      id: 'comp-pln-np',
      code: 'CMP-0014',
      legal: 'PT PLN Nusantara Power',
      common: 'PLN Nusantara Power',
      slug: 'pt-pln-nusantara-power',
      prev: 'PT Pembangkitan Jawa-Bali (PT PJB)',
      parentId: 'comp-pln',
      group: 'PLN Group',
      role: 'Subsidiary',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Power Generation Subholding',
      commodities: 'Thermal, Combined-Cycle, Solar & Hydro Power',
      activities: 'Operates major Java-Bali and outer-island generation complexes including Paiton and Muara Tawar.',
      province: 'East Java',
      city: 'Surabaya',
      website: 'https://www.plnnusantarapower.co.id',
      summary: 'PLN generation subholding headquartered in Surabaya operating thermal, combined-cycle, and renewable plants.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Formerly PT PJB.',
      links: [['mkt-02', 'sub-02-05', 1], ['mkt-02', 'sub-02-06', 0]],
      source: { url: 'https://www.plnnusantarapower.co.id', pub: 'PLN Nusantara Power', title: 'Power Plant Operations Portfolio', type: 'Corporate Filing' },
    },
    {
      id: 'comp-pertamina',
      code: 'CMP-0015',
      legal: 'PT Pertamina (Persero)',
      common: 'Pertamina',
      slug: 'pt-pertamina-persero',
      group: 'Pertamina Group',
      role: 'Parent / Holding',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Integrated National Energy Holding',
      commodities: 'Crude Oil, Natural Gas, Refined Fuels, Petrochemicals, Geothermal',
      activities: 'National energy holding company structured across Upstream, Refining & Petrochemical, Gas, and Power/NRE subholdings.',
      province: 'DKI Jakarta',
      city: 'Central Jakarta',
      website: 'https://www.pertamina.com',
      summary: 'Indonesia state-owned integrated oil, gas, refining, and renewable energy holding company.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Parent of Kilang Pertamina Internasional, Pertamina Hulu Energi, PGN, and Pertamina Geothermal Energy.',
      links: [['mkt-03', 'sub-03-01', 1], ['mkt-03', 'sub-03-08', 0]],
      source: { url: 'https://www.pertamina.com', pub: 'PT Pertamina (Persero)', title: 'Subholding Architecture & Annual Report', type: 'Annual Report' },
    },
    {
      id: 'comp-kpi',
      code: 'CMP-0016',
      legal: 'PT Kilang Pertamina Internasional',
      common: 'Kilang Pertamina Internasional',
      slug: 'pt-kilang-pertamina-internasional',
      parentId: 'comp-pertamina',
      group: 'Pertamina Group',
      role: 'Subsidiary',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Oil Refining & Petrochemical Subholding',
      commodities: 'Fuel Products, Naphtha, LPG, Polypropylene, Aromatics',
      activities: 'Operates Indonesia national oil refineries (Dumai, Plaju, Cilacap, Balikpapan, Balongan, Kasim) and RDMP upgrades.',
      province: 'DKI Jakarta',
      city: 'Central Jakarta',
      website: 'https://kpi.pertamina.com',
      summary: 'Refining and petrochemical subholding of PT Pertamina (Persero) executing RDMP refinery modernization.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'High CAPEX/OPEX demand for rotating equipment, heat exchangers, catalysts, and wastewater treatment.',
      links: [['mkt-03', 'sub-03-08', 1], ['mkt-03', 'sub-03-04', 0]],
      source: { url: 'https://kpi.pertamina.com', pub: 'PT Kilang Pertamina Internasional', title: 'Refinery Units & RDMP Projects', type: 'Corporate Filing' },
    },
    {
      id: 'comp-pgeo',
      code: 'CMP-0017',
      legal: 'PT Pertamina Geothermal Energy Tbk',
      common: 'Pertamina Geothermal Energy',
      slug: 'pt-pertamina-geothermal-energy-tbk',
      parentId: 'comp-pertamina',
      group: 'Pertamina Group',
      role: 'Subsidiary',
      ownership: 'Publicly Listed',
      origin: 'Indonesia',
      classification: 'Geothermal Steam & Power Generation',
      commodities: 'Geothermal Steam, Geothermal Electricity',
      activities: 'Exploration, steamfield production, and geothermal power plant operation in Kamojang, Ulubelu, Lahendong, Karaha.',
      province: 'DKI Jakarta',
      city: 'Central Jakarta',
      website: 'https://www.pge.pertamina.com',
      summary: 'IDX-listed geothermal energy operator under Pertamina Power & New Renewable Energy.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: PGEO. Operates steam separation, brine reinjection, and turbine condenser utilities.',
      links: [['mkt-02', 'sub-02-07', 1]],
      source: { url: 'https://www.pge.pertamina.com', pub: 'Pertamina Geothermal Energy', title: 'Geothermal Working Areas & Operations', type: 'Annual Report' },
    },
    {
      id: 'comp-pgn',
      code: 'CMP-0018',
      legal: 'PT Perusahaan Gas Negara Tbk',
      common: 'PGN',
      slug: 'pt-perusahaan-gas-negara-tbk',
      parentId: 'comp-pertamina',
      group: 'Pertamina Group',
      role: 'Subsidiary',
      ownership: 'Publicly Listed',
      origin: 'Indonesia',
      classification: 'Natural Gas Transmission, Distribution & LNG',
      commodities: 'Natural Gas, LNG Regasification, Pipeline Transport',
      activities: 'Midstream natural gas pipeline transmission, industrial city-gas distribution, and LNG regasification terminals.',
      province: 'DKI Jakarta',
      city: 'West Jakarta',
      website: 'https://www.pgn.co.id',
      summary: 'Pertamina Gas Subholding operating national transmission pipelines and LNG regasification infrastructure.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: PGAS.',
      links: [['mkt-03', 'sub-03-09', 1], ['mkt-03', 'sub-03-07', 0]],
      source: { url: 'https://www.pgn.co.id', pub: 'PT PGN Tbk', title: 'Gas Infrastructure Network Disclosure', type: 'Annual Report' },
    },
    {
      id: 'comp-cikarang-listrindo',
      code: 'CMP-0019',
      legal: 'PT Cikarang Listrindo Tbk',
      common: 'Cikarang Listrindo',
      slug: 'pt-cikarang-listrindo-tbk',
      group: 'Cikarang Listrindo',
      role: 'Operating Company',
      ownership: 'Publicly Listed',
      origin: 'Indonesia',
      classification: 'Industrial Estate Power & Utility Provider',
      commodities: 'Electricity, Industrial Steam',
      activities: 'Independent power producer supplying five major industrial estates in Cikarang, Bekasi.',
      province: 'West Java',
      city: 'Bekasi',
      website: 'https://www.listrindo.com',
      summary: 'Private IPP operating gas-fired combined-cycle and biomass co-fired power plants serving Bekasi industrial estates.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: POWR. Supplies Jababeka, MM2100, EJIP, Hyundai, and Delta Silicon.',
      links: [['mkt-02', 'sub-02-06', 1], ['mkt-06', 'sub-06-04', 0]],
      source: { url: 'https://www.listrindo.com', pub: 'Cikarang Listrindo', title: 'Power Plants & Industrial Estate Supply', type: 'Annual Report' },
    },
    {
      id: 'comp-krakatau-steel',
      code: 'CMP-0020',
      legal: 'PT Krakatau Steel (Persero) Tbk',
      common: 'Krakatau Steel',
      slug: 'pt-krakatau-steel-persero-tbk',
      group: 'Krakatau Steel Group',
      role: 'Parent / Holding',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Integrated Steel Manufacturing',
      commodities: 'Hot Rolled Coil, Cold Rolled Coil, Wire Rod',
      activities: 'Flat and long steel manufacturing in Cilegon plus industrial estate, port, and water utilities via subsidiaries.',
      province: 'Banten',
      city: 'Cilegon',
      website: 'https://www.krakatausteel.com',
      summary: 'State-owned integrated steel producer in Cilegon with downstream infrastructure and industrial utility subsidiaries.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: KRAS. Parent of PT Krakatau Sarana Infrastruktur.',
      links: [['mkt-04', 'sub-04-01', 1]],
      source: { url: 'https://www.krakatausteel.com', pub: 'PT Krakatau Steel Tbk', title: 'Annual Report & Cilegon Operations', type: 'Annual Report' },
    },
    {
      id: 'comp-krakatau-infra',
      code: 'CMP-0021',
      legal: 'PT Krakatau Sarana Infrastruktur',
      common: 'Krakatau Sarana Infrastruktur',
      slug: 'pt-krakatau-sarana-infrastruktur',
      parentId: 'comp-krakatau-steel',
      group: 'Krakatau Steel Group',
      role: 'Industrial Estate Operator',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Industrial Estate, Port & Water Utilities',
      commodities: 'Industrial Land, Treated Industrial Water, Port Bulk Handling',
      activities: 'Operates Krakatau Industrial Estate Cilegon, Krakatau Tirta Industri water treatment, and Krakatau Bandar Samudera port.',
      province: 'Banten',
      city: 'Cilegon',
      website: 'https://www.krakatausteel.com',
      summary: 'Industrial infrastructure subholding providing estates, bulk port handling, and industrial water supply in Banten.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Serves Cilegon petrochemical and steel cluster.',
      links: [['mkt-06', 'sub-06-05', 1], ['mkt-06', 'sub-06-01', 0], ['mkt-06', 'sub-06-07', 0]],
      source: { url: 'https://www.krakatausteel.com', pub: 'Krakatau Steel Group', title: 'Infrastructure Subholding Disclosure', type: 'Corporate Filing' },
    },
    {
      id: 'comp-sbi',
      code: 'CMP-0022',
      legal: 'PT Solusi Bangun Indonesia Tbk',
      common: 'Solusi Bangun Indonesia',
      slug: 'pt-solusi-bangun-indonesia-tbk',
      prev: 'PT Holcim Indonesia Tbk; PT Semen Cibinong Tbk',
      parentId: 'comp-semen-ind',
      group: 'SIG Group',
      role: 'Subsidiary',
      ownership: 'Publicly Listed',
      origin: 'Indonesia / Japan',
      classification: 'Cement, Ready-Mix & Waste Co-Processing',
      commodities: 'Cement, Ready-Mix Concrete, Aggregates, RDF Alternative Fuel',
      activities: 'Cement manufacturing in Narogong, Cilacap, Tuban, and Lhoknga plus Nathabumi industrial waste co-processing.',
      province: 'DKI Jakarta',
      city: 'South Jakarta',
      website: 'https://solusibangunindonesia.com',
      summary: 'SIG subsidiary (with Taiheiyo Cement partnership) operating four integrated cement plants and waste co-processing.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: SMCB. Historical names preserved in aliases for duplicate prevention.',
      links: [['mkt-04', 'sub-04-02', 1], ['mkt-06', 'sub-06-06', 0]],
      source: { url: 'https://solusibangunindonesia.com', pub: 'Solusi Bangun Indonesia', title: 'Company History & Plant Operations', type: 'Annual Report' },
    },
    {
      id: 'comp-indocement',
      code: 'CMP-0023',
      legal: 'PT Indocement Tunggal Prakarsa Tbk',
      common: 'Indocement (Tiga Roda)',
      slug: 'pt-indocement-tunggal-prakarsa-tbk',
      group: 'Heidelberg Materials Group',
      role: 'Operating Company',
      ownership: 'Multinational',
      origin: 'Germany / Indonesia',
      classification: 'Cement & Concrete Manufacturing',
      commodities: 'Portland Cement, Clinker, Ready-Mix Concrete',
      activities: 'Operates integrated cement complexes in Citeureup, Palimanan, Tarjun, and Grobogan.',
      province: 'West Java',
      city: 'Bogor',
      website: 'https://www.indocement.co.id',
      summary: 'Major Indonesian cement manufacturer backed by Heidelberg Materials.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: INTP.',
      links: [['mkt-04', 'sub-04-02', 1]],
      source: { url: 'https://www.indocement.co.id', pub: 'PT Indocement Tbk', title: 'Plant Complexes & Sustainability Report', type: 'Annual Report' },
    },
    {
      id: 'comp-asahimas-glass',
      code: 'CMP-0024',
      legal: 'PT Asahimas Flat Glass Tbk',
      common: 'Asahimas Flat Glass',
      slug: 'pt-asahimas-flat-glass-tbk',
      group: 'AGC Inc.',
      role: 'Subsidiary',
      ownership: 'Multinational',
      origin: 'Japan / Indonesia',
      classification: 'Flat & Automotive Glass Manufacturing',
      commodities: 'Float Glass, Automotive Safety Glass, Mirror & Coated Glass',
      activities: 'Continuous float glass furnace operations and automotive glass fabrication in Cikampek and Sidoarjo.',
      province: 'West Java',
      city: 'Karawang',
      website: 'https://www.amfg.co.id',
      summary: 'Leading Indonesian flat and automotive glass producer requiring high-temperature refractory and furnace utilities.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: AMFG.',
      links: [['mkt-04', 'sub-04-07', 1], ['mkt-04', 'sub-04-08', 0]],
      source: { url: 'https://www.amfg.co.id', pub: 'Asahimas Flat Glass', title: 'Manufacturing Facilities Profile', type: 'Corporate Filing' },
    },
    {
      id: 'comp-pupuk-id',
      code: 'CMP-0025',
      legal: 'PT Pupuk Indonesia (Persero)',
      common: 'Pupuk Indonesia',
      slug: 'pt-pupuk-indonesia-persero',
      prev: 'PT Pupuk Sriwidjaja (Persero)',
      group: 'Pupuk Indonesia Group',
      role: 'Parent / Holding',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Fertilizer & Petrochemical Holding',
      commodities: 'Urea, Ammonia, NPK, Sulfuric Acid, Phosphoric Acid',
      activities: 'National fertilizer and industrial chemical holding operating Pusri, Pupuk Kaltim, Petrokimia Gresik, Pupuk Kujang, and PIM.',
      province: 'DKI Jakarta',
      city: 'West Jakarta',
      website: 'https://www.pupuk-indonesia.com',
      summary: 'State-owned fertilizer and chemical manufacturing holding across Sumatra, Java, and Kalimantan.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Parent of Pupuk Kaltim and Petrokimia Gresik.',
      links: [['mkt-05', 'sub-05-01', 1]],
      source: { url: 'https://www.pupuk-indonesia.com', pub: 'PT Pupuk Indonesia', title: 'Corporate Group & Production Subsidiaries', type: 'Annual Report' },
    },
    {
      id: 'comp-pupuk-kaltim',
      code: 'CMP-0026',
      legal: 'PT Pupuk Kalimantan Timur',
      common: 'Pupuk Kaltim',
      slug: 'pt-pupuk-kalimantan-timur',
      parentId: 'comp-pupuk-id',
      group: 'Pupuk Indonesia Group',
      role: 'Subsidiary',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Ammonia, Urea & NPK Production',
      commodities: 'Ammonia, Urea, NPK, Coal Boilers & Desalination Utilities',
      activities: 'Operates five integrated ammonia-urea trains and dedicated port/utility facilities in Bontang.',
      province: 'East Kalimantan',
      city: 'Bontang',
      website: 'https://pupukkaltim.com',
      summary: 'One of Asia largest integrated ammonia and urea manufacturing complexes in Bontang, East Kalimantan.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Major high-pressure steam, compressor, and water desalination user.',
      links: [['mkt-05', 'sub-05-01', 1]],
      source: { url: 'https://pupukkaltim.com', pub: 'Pupuk Kaltim', title: 'Bontang Production Plants & Utilities', type: 'Corporate Filing' },
    },
    {
      id: 'comp-petrokimia-gresik',
      code: 'CMP-0027',
      legal: 'PT Petrokimia Gresik',
      common: 'Petrokimia Gresik',
      slug: 'pt-petrokimia-gresik',
      parentId: 'comp-pupuk-id',
      group: 'Pupuk Indonesia Group',
      role: 'Subsidiary',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Integrated Fertilizer & Industrial Chemicals',
      commodities: 'NPK, ZA, Urea, Sulfuric Acid, Phosphoric Acid, Gypsum',
      activities: 'Operates over 30 chemical and fertilizer plants plus deep-water jetty and water treatment infrastructure in Gresik.',
      province: 'East Java',
      city: 'Gresik',
      website: 'https://petrokimia-gresik.com',
      summary: 'Comprehensive fertilizer and industrial chemical complex in Gresik, East Java.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Strong synergy with Gresik industrial corridor water & acid handling.',
      links: [['mkt-05', 'sub-05-01', 1], ['mkt-06', 'sub-06-01', 0]],
      source: { url: 'https://petrokimia-gresik.com', pub: 'PT Petrokimia Gresik', title: 'Plant Directory & Jetty Facilities', type: 'Corporate Filing' },
    },
    {
      id: 'comp-indah-kiat',
      code: 'CMP-0028',
      legal: 'PT Indah Kiat Pulp & Paper Tbk',
      common: 'Indah Kiat Pulp & Paper',
      slug: 'pt-indah-kiat-pulp-paper-tbk',
      group: 'Sinar Mas / APP Group',
      role: 'Operating Company',
      ownership: 'Publicly Listed',
      origin: 'Indonesia',
      classification: 'Pulp, Paper & Packaging Manufacturing',
      commodities: 'Bleached Hardwood Kraft Pulp, Cultural Paper, Industrial Packaging',
      activities: 'Integrated kraft pulp and paper milling in Perawang (Riau), Serang, and Tangerang with captive recovery boilers.',
      province: 'DKI Jakarta',
      city: 'Central Jakarta',
      website: 'https://asiapulppaper.com',
      summary: 'IDX-listed integrated pulp and paper manufacturer under Asia Pulp & Paper.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: INKP. Massive process water, chemical recovery, and effluent treatment operations.',
      links: [['mkt-05', 'sub-05-02', 1], ['mkt-06', 'sub-06-02', 0]],
      source: { url: 'https://asiapulppaper.com', pub: 'Indah Kiat / APP', title: 'IDX Filings & Mill Overview', type: 'Annual Report' },
    },
    {
      id: 'comp-rapp',
      code: 'CMP-0029',
      legal: 'PT Riau Andalan Pulp and Paper',
      common: 'RAPP (APRIL Group)',
      slug: 'pt-riau-andalan-pulp-and-paper',
      group: 'Royal Golden Eagle (RGE)',
      role: 'Operating Company',
      ownership: 'Private Domestic',
      origin: 'Indonesia / Singapore',
      classification: 'Pulp, Paper & Dissolving Pulp',
      commodities: 'Bleached Kraft Pulp, Paper, Viscose Dissolving Pulp',
      activities: 'Operates integrated pulp, paper, and biomass power complex in Pangkalan Kerinci, Riau.',
      province: 'Riau',
      city: 'Pelalawan',
      website: 'https://www.aprilasia.com',
      summary: 'One of Indonesia largest single-site integrated pulp, paper, and captive bio-energy complexes in Riau.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Extensive chemical recovery, water treatment, and steam turbine systems.',
      links: [['mkt-05', 'sub-05-02', 1], ['mkt-05', 'sub-05-08', 0]],
      source: { url: 'https://www.aprilasia.com', pub: 'APRIL Group', title: 'Pangkalan Kerinci Mill Profile', type: 'Corporate Filing' },
    },
    {
      id: 'comp-jababeka',
      code: 'CMP-0030',
      legal: 'PT Kawasan Industri Jababeka Tbk',
      common: 'Jababeka',
      slug: 'pt-kawasan-industri-jababeka-tbk',
      group: 'Jababeka Group',
      role: 'Industrial Estate Operator',
      ownership: 'Publicly Listed',
      origin: 'Indonesia',
      classification: 'Industrial Estate & Utility Infrastructure',
      commodities: 'Industrial Estates, Water Treatment, Wastewater Treatment, Dry Port',
      activities: 'Develops and operates Jababeka Cikarang, Kendal Industrial Park (JV), and dedicated water/wastewater utility plants.',
      province: 'West Java',
      city: 'Bekasi',
      website: 'https://www.jababeka.com',
      summary: 'Publicly listed industrial estate developer operating centralized water and wastewater treatment plants for manufacturing tenants.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: KIJA. Direct infrastructure & utility operator.',
      links: [['mkt-06', 'sub-06-09', 1], ['mkt-06', 'sub-06-01', 0], ['mkt-06', 'sub-06-02', 0]],
      source: { url: 'https://www.jababeka.com', pub: 'PT Jababeka Tbk', title: 'Industrial Estate & Infrastructure Services', type: 'Annual Report' },
    },
    {
      id: 'comp-ppli',
      code: 'CMP-0031',
      legal: 'PT Prasadha Pamunah Limbah Industri',
      common: 'PPLI',
      slug: 'pt-prasadha-pamunah-limbah-industri',
      group: 'Dowa Eco-System',
      role: 'Operating Company',
      ownership: 'Multinational',
      origin: 'Japan / Indonesia',
      classification: 'Hazardous Industrial Waste & Environmental Treatment',
      commodities: 'B3 Hazardous Waste Incineration, Stabilization, Wastewater Treatment',
      activities: 'Integrated hazardous industrial waste collection, laboratory analysis, incineration, stabilization, and landfill engineering.',
      province: 'West Java',
      city: 'Bogor',
      website: 'https://www.ppli.co.id',
      summary: 'Major licensed hazardous industrial waste management and environmental processing operator in Indonesia.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Operates Nambo / Klapanunggal environmental facility.',
      links: [['mkt-06', 'sub-06-06', 1], ['mkt-06', 'sub-06-03', 0]],
      source: { url: 'https://www.ppli.co.id', pub: 'PT PPLI', title: 'Environmental Processing Facility Capabilities', type: 'Corporate Filing' },
    },
    {
      id: 'comp-pelindo',
      code: 'CMP-0032',
      legal: 'PT Pelabuhan Indonesia (Persero)',
      common: 'Pelindo',
      slug: 'pt-pelabuhan-indonesia-persero',
      prev: 'Pelindo I, II, III, IV (Merged 2021)',
      group: 'Pelindo Group',
      role: 'Parent / Holding',
      ownership: 'SOE',
      origin: 'Indonesia',
      classification: 'Ports, Marine & Bulk Terminal Infrastructure',
      commodities: 'Container & Bulk Terminals, Marine Logistics, Industrial Port Estates',
      activities: 'National port operator managing container, liquid bulk, dry bulk, and industrial terminals across Indonesia.',
      province: 'DKI Jakarta',
      city: 'North Jakarta',
      website: 'https://www.pelindo.co.id',
      summary: 'Merged state-owned port operator managing Tanjung Priok, Tanjung Perak, Belawan, Makassar, and bulk terminals.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'Merged Pelindo I–IV in October 2021.',
      links: [['mkt-06', 'sub-06-07', 1], ['mkt-06', 'sub-06-08', 0]],
      source: { url: 'https://www.pelindo.co.id', pub: 'PT Pelindo (Persero)', title: 'Port Terminals & Infrastructure Merger Profile', type: 'Annual Report' },
    },
    {
      id: 'comp-indofood',
      code: 'CMP-0033',
      legal: 'PT Indofood Sukses Makmur Tbk',
      common: 'Indofood',
      slug: 'pt-indofood-sukses-makmur-tbk',
      group: 'Salim Group',
      role: 'Parent / Holding',
      ownership: 'Publicly Listed',
      origin: 'Indonesia',
      classification: 'Integrated Food, Flour Milling & Beverage Processing',
      commodities: 'Wheat Flour, Consumer Branded Food, Packaging, Cooking Oil',
      activities: 'Integrated food manufacturing including Bogasari flour mills, packaged foods, dairy, and beverages across Indonesia.',
      province: 'DKI Jakarta',
      city: 'South Jakarta',
      website: 'https://www.indofood.com',
      summary: 'Major Indonesian integrated food and beverage manufacturer operating Bogasari flour mills and consumer food plants.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: INDF. Operates large-scale food-grade steam, refrigeration, water, and wastewater systems.',
      links: [['mkt-05', 'sub-05-03', 1], ['mkt-05', 'sub-05-04', 0]],
      source: { url: 'https://www.indofood.com', pub: 'PT Indofood Sukses Makmur Tbk', title: 'Annual Report & Bogasari Operations', type: 'Annual Report' },
    },
    {
      id: 'comp-smart',
      code: 'CMP-0034',
      legal: 'PT Sinar Mas Agro Resources and Technology Tbk',
      common: 'SMART (Sinar Mas Agribusiness)',
      slug: 'pt-smart-tbk',
      group: 'Sinar Mas Group',
      role: 'Operating Company',
      ownership: 'Publicly Listed',
      origin: 'Indonesia / Singapore',
      classification: 'Palm Oil Refining, Oleochemicals & Biodiesel',
      commodities: 'Refined Palm Oil, Oleochemicals, Fatty Acids, Biodiesel, Glycerin',
      activities: 'Palm oil milling, downstream refining, oleochemical processing, and biodiesel production in Marunda, Tarjun, and Surabaya.',
      province: 'DKI Jakarta',
      city: 'Central Jakarta',
      website: 'https://www.smart-tbk.com',
      summary: 'IDX-listed integrated agribusiness operating palm oil refineries, oleochemical plants, and port bulk terminals.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: SMAR. Key downstream oleochemical and fatty-acid steam/vacuum process user.',
      links: [['mkt-05', 'sub-05-06', 1], ['mkt-06', 'sub-06-08', 0]],
      source: { url: 'https://www.smart-tbk.com', pub: 'PT SMART Tbk', title: 'Refineries & Oleochemicals Portfolio', type: 'Annual Report' },
    },
    {
      id: 'comp-astra',
      code: 'CMP-0035',
      legal: 'PT Astra International Tbk',
      common: 'Astra International',
      slug: 'pt-astra-international-tbk',
      group: 'Astra Group',
      role: 'Parent / Holding',
      ownership: 'Publicly Listed',
      origin: 'Indonesia / Singapore',
      classification: 'Automotive Manufacturing, Heavy Equipment & Industrial Group',
      commodities: 'Automotive Vehicles & Components, Heavy Equipment, Energy & Infrastructure',
      activities: 'Diversified industrial conglomerate anchored by automotive manufacturing, precision components, mining contracting, and infrastructure.',
      province: 'DKI Jakarta',
      city: 'North Jakarta',
      website: 'https://www.astra.co.id',
      summary: 'Leading Indonesian diversified industrial group operating automotive and component manufacturing complexes in Sunter and Karawang.',
      opStatus: 'Active',
      verif: 'Verified',
      pub: 1,
      notes: 'IDX: ASII.',
      links: [['mkt-05', 'sub-05-04', 1], ['mkt-01', 'sub-01-05', 0]],
      source: { url: 'https://www.astra.co.id', pub: 'PT Astra International Tbk', title: 'Annual Report & Manufacturing Footprint', type: 'Annual Report' },
    },
  ];

  const insertCompany = db.prepare(`
    INSERT OR IGNORE INTO companies (
      id, company_code, legal_name, common_name, slug, normalized_name, previous_names,
      parent_company_id, corporate_group_name, entity_role, ownership_type, country_of_origin,
      business_classification, main_commodities, business_activities,
      headquarters_province, headquarters_city, website_url, overview_summary,
      operating_status, verification_status, is_public_approved, verified_by, verified_at,
      analyst_notes, research_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertLink = db.prepare(
    `INSERT OR IGNORE INTO company_market_links (id, company_id, market_category_id, subsector_id, is_primary, verification_status)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertSource = db.prepare(
    `INSERT OR IGNORE INTO sources (id, source_url, publisher, title, source_type, created_by) VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertEntitySource = db.prepare(
    `INSERT OR IGNORE INTO entity_source_links (id, entity_type, entity_id, source_id, research_date, analyst_notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertAlias = db.prepare(
    `INSERT OR IGNORE INTO company_aliases (id, company_id, alias_name, normalized_alias, alias_type) VALUES (?, ?, ?, ?, ?)`
  );

  const usedCompanyCodes = new Set(
    (db.prepare('SELECT company_code FROM companies WHERE company_code IS NOT NULL').all() as Array<{ company_code: string }>).map(
      (r) => r.company_code
    )
  );

  for (const c of companiesData) {
    const code = usedCompanyCodes.has(c.code) ? allocateNextCompanyCode(db) : c.code;
    usedCompanyCodes.add(code);
    insertCompany.run(
      c.id,
      code,
      c.legal,
      c.common,
      c.slug,
      normalizeCompanyName(c.legal),
      c.prev || null,
      c.parentId || null,
      c.group,
      c.role,
      c.ownership,
      c.origin,
      c.classification,
      c.commodities,
      c.activities,
      c.province,
      c.city,
      c.website,
      c.summary,
      c.opStatus,
      c.verif,
      c.pub,
      c.verif === 'Verified' ? reviewerId : null,
      c.verif === 'Verified' ? new Date().toISOString() : null,
      c.notes,
      researchDate
    );

    // Alias for common name and previous names
    insertAlias.run(crypto.randomUUID(), c.id, c.common, normalizeCompanyName(c.common), 'Abbreviation');
    if (c.prev) {
      for (const prevName of c.prev.split(';').map((s) => s.trim()).filter(Boolean)) {
        insertAlias.run(crypto.randomUUID(), c.id, prevName, normalizeCompanyName(prevName), 'Former Name');
      }
    }

    for (const [mktId, subId, isPrimary] of c.links) {
      insertLink.run(crypto.randomUUID(), c.id, mktId, subId, isPrimary, c.verif);
    }

    const srcId = `src-${c.id}`;
    insertSource.run(srcId, c.source.url, c.source.pub, c.source.title, c.source.type, 'usr-researcher-01');
    insertEntitySource.run(crypto.randomUUID(), 'company', c.id, srcId, researchDate, c.notes);
  }

  // Add aliases for existing Vale & SIG too
  insertAlias.run(crypto.randomUUID(), 'comp-vale-id', 'PT Inco Tbk', normalizeCompanyName('PT Inco Tbk'), 'Former Name');
  insertAlias.run(crypto.randomUUID(), 'comp-semen-ind', 'PT Semen Gresik', normalizeCompanyName('PT Semen Gresik'), 'Former Name');

  // Corporate relationships mapping
  const rels: Array<[string, string, string, number | null, string]> = [
    ['comp-mind-id', 'comp-freeport-id', 'Parent-Subsidiary', 51.23, 'Majority SOE holding control via MIND ID & Inalum'],
    ['comp-mind-id', 'comp-antam', 'Parent-Subsidiary', 65.0, 'SOE mining holding subsidiary'],
    ['comp-mind-id', 'comp-ptba', 'Parent-Subsidiary', 65.93, 'SOE coal & terminal subsidiary'],
    ['comp-mind-id', 'comp-inalum', 'Parent-Subsidiary', 100.0, 'SOE aluminium smelting subsidiary'],
    ['comp-mind-id', 'comp-vale-id', 'Joint Venture', 34.0, 'Strategic MIND ID shareholding in PT Vale Indonesia Tbk'],
    ['comp-pln', 'comp-pln-ip', 'Parent-Subsidiary', 100.0, 'PLN Generation Subholding'],
    ['comp-pln', 'comp-pln-np', 'Parent-Subsidiary', 100.0, 'PLN Generation Subholding'],
    ['comp-pertamina', 'comp-kpi', 'Parent-Subsidiary', 100.0, 'Pertamina Refining & Petrochemical Subholding'],
    ['comp-pertamina', 'comp-pgeo', 'Parent-Subsidiary', 69.0, 'Pertamina Power & NRE geothermal subsidiary'],
    ['comp-pertamina', 'comp-pgn', 'Parent-Subsidiary', 56.96, 'Pertamina Gas Subholding'],
    ['comp-krakatau-steel', 'comp-krakatau-infra', 'Parent-Subsidiary', 100.0, 'Krakatau Industrial Infrastructure Subholding'],
    ['comp-semen-ind', 'comp-sbi', 'Parent-Subsidiary', 83.52, 'SIG cement subsidiary'],
    ['comp-pupuk-id', 'comp-pupuk-kaltim', 'Parent-Subsidiary', 99.99, 'Pupuk Indonesia fertilizer subsidiary'],
    ['comp-pupuk-id', 'comp-petrokimia-gresik', 'Parent-Subsidiary', 99.99, 'Pupuk Indonesia fertilizer & chemical subsidiary'],
  ];
  const insertRel = db.prepare(
    `INSERT OR IGNORE INTO corporate_relationships (id, parent_company_id, child_company_id, relationship_type, ownership_pct, notes, verification_status)
     VALUES (?, ?, ?, ?, ?, ?, 'Verified')`
  );
  for (const r of rels) {
    insertRel.run(crypto.randomUUID(), ...r);
  }

  // Real Researched Facilities / Plants linked 1-to-many to Company Master
  const facilitiesData: Array<{
    id: string;
    code: string;
    compId: string;
    ftId: string;
    name: string;
    slug: string;
    province: string;
    city: string;
    estate?: string;
    lat?: number;
    lon?: number;
    products: string;
    cap: string;
    lines: string;
    tech: string;
    utilities: string;
    opStatus: string;
    summary: string;
  }> = [
    {
      id: 'fac-grasberg',
      code: 'PLT-0004',
      compId: 'comp-freeport-id',
      ftId: 'ft-mine',
      name: 'Grasberg Minerals District Operations',
      slug: 'grasberg-minerals-district',
      province: 'Central Papua',
      city: 'Mimika',
      estate: 'Tembagapura Operations',
      lat: -4.053,
      lon: 137.116,
      products: 'Copper Concentrate, Gold, Silver',
      cap: 'Large-scale underground block caving & milling complex',
      lines: 'Grasberg Block Cave, Deep MLZ, Concentrator Mills',
      tech: 'Underground Block Caving & Flotation Concentrator',
      utilities: 'Portsite Amamapare, Coal/Diesel Power, Slurry Concentrate Pipeline',
      opStatus: 'Active',
      summary: 'World-scale underground copper and gold mining and milling district in Central Papua.',
    },
    {
      id: 'fac-manyar-smelter',
      code: 'PLT-0005',
      compId: 'comp-freeport-id',
      ftId: 'ft-smelter',
      name: 'Manyar Copper Smelter & Precious Metals Refinery',
      slug: 'manyar-copper-smelter-gresik',
      province: 'East Java',
      city: 'Gresik',
      estate: 'JIIPE Gresik Industrial Estate',
      lat: -7.105,
      lon: 112.608,
      products: 'Copper Cathode, Gold, Silver, Sulfuric Acid, Slag',
      cap: '1.7 Mtpa copper concentrate smelting design capacity',
      lines: 'Flash Smelting Furnace, Flash Converting, Electrorefinery, PMR',
      tech: 'Outotec Flash Smelting & Converting + Sulfuric Acid Double Absorption',
      utilities: 'Desalination Plant, Oxygen Plant, Effluent Treatment, Dedicated Jetty',
      opStatus: 'Active',
      summary: 'Single-line copper smelter and precious metals refinery at JIIPE Gresik.',
    },
    {
      id: 'fac-pomalaa-antam',
      code: 'PLT-0006',
      compId: 'comp-antam',
      ftId: 'ft-smelter',
      name: 'Pomalaa Ferronickel Smelting Complex',
      slug: 'pomalaa-ferronickel-complex',
      province: 'Southeast Sulawesi',
      city: 'Kolaka',
      lat: -4.167,
      lon: 121.608,
      products: 'Ferronickel (FeNi)',
      cap: '~27,000 TNi per year',
      lines: 'FeNi Plant Lines I–IV',
      tech: 'Rotary Kiln-Electric Furnace (RKEF)',
      utilities: 'Captive Coal & Diesel Power Plants, Dedicated Ore Jetty',
      opStatus: 'Active',
      summary: 'Long-operating ferronickel smelting complex in Southeast Sulawesi.',
    },
    {
      id: 'fac-tarahan-ptba',
      code: 'PLT-0007',
      compId: 'comp-ptba',
      ftId: 'ft-terminal',
      name: 'Tarahan Coal Port Terminal',
      slug: 'tarahan-coal-port-terminal',
      province: 'Lampung',
      city: 'Bandar Lampung',
      lat: -5.524,
      lon: 105.335,
      products: 'Thermal Coal Handling & Loading',
      cap: '25 Mtpa coal handling capacity class',
      lines: 'Rotary Car Dumpers, Stacker-Reclaimers, Ship Loaders',
      tech: 'Automated Bulk Material Handling & Dust Suppression',
      utilities: 'Captive Coal Power Plant, Conveyor Network, Deepwater Jetty',
      opStatus: 'Active',
      summary: 'Dedicated coal receiving, stockpiling, and vessel loading terminal in Lampung.',
    },
    {
      id: 'fac-kuala-tanjung',
      code: 'PLT-0008',
      compId: 'comp-inalum',
      ftId: 'ft-smelter',
      name: 'Kuala Tanjung Aluminium Smelter',
      slug: 'kuala-tanjung-aluminium-smelter',
      province: 'North Sumatra',
      city: 'Batu Bara',
      lat: 3.356,
      lon: 99.455,
      products: 'Aluminium Ingot, Foundry Alloy, Billet',
      cap: '~250,000–275,000 tpa primary aluminium',
      lines: '3 Reduction Potlines, Anode Baking, Casting Plant',
      tech: 'Hall-Héroult Electrolytic Reduction',
      utilities: 'Asahan Hydroelectric Transmission, Scrubber & Fume Treatment',
      opStatus: 'Active',
      summary: 'Primary aluminium smelting complex in North Sumatra powered by Asahan hydroelectricity.',
    },
    {
      id: 'fac-batu-hijau',
      code: 'PLT-0009',
      compId: 'comp-amman',
      ftId: 'ft-mine',
      name: 'Batu Hijau Mine & West Sumbawa Smelter Complex',
      slug: 'batu-hijau-sumbawa-complex',
      province: 'West Nusa Tenggara',
      city: 'West Sumbawa',
      lat: -8.966,
      lon: 116.866,
      products: 'Copper Concentrate, Copper Cathode, Gold',
      cap: '900,000 tpa concentrate smelter capacity',
      lines: 'Open-Pit Mining, Concentrator, Copper Smelter & PMR',
      tech: 'Flotation Concentration + Double Flash Copper Smelting',
      utilities: 'Combined-Cycle Gas/LNG Power & Benete Port Terminal',
      opStatus: 'Active',
      summary: 'Integrated open-pit copper-gold mine and downstream smelter in West Sumbawa.',
    },
    {
      id: 'fac-obi-harita',
      code: 'PLT-0010',
      compId: 'comp-harita-tbp',
      ftId: 'ft-smelter',
      name: 'Obi Island Integrated Nickel RKEF & HPAL Complex',
      slug: 'obi-island-nickel-complex',
      province: 'North Maluku',
      city: 'South Halmahera',
      estate: 'Kawasi Industrial Zone',
      lat: -1.539,
      lon: 127.437,
      products: 'Ferronickel, MHP, Nickel Sulfate',
      cap: 'Multi-line RKEF & HPAL autoclaves',
      lines: 'MSP / KPS RKEF Lines + HPL / ONC HPAL Trains',
      tech: 'High-Pressure Acid Leach (HPAL) & RKEF',
      utilities: 'Sulfuric Acid Plants, Desalination, Captive Power, Dry-Stack Tailings',
      opStatus: 'Active',
      summary: 'Integrated nickel battery-material HPAL and ferronickel smelting complex on Obi Island.',
    },
    {
      id: 'fac-suralaya',
      code: 'PLT-0011',
      compId: 'comp-pln-ip',
      ftId: 'ft-power',
      name: 'Suralaya Coal-Fired Power Station',
      slug: 'suralaya-power-station-banten',
      province: 'Banten',
      city: 'Cilegon',
      lat: -5.893,
      lon: 106.031,
      products: 'Baseload Electricity',
      cap: '4,025 MW total installed capacity (Units 1–8)',
      lines: 'Units 1–7 Subcritical + Unit 8 Supercritical',
      tech: 'Pulverized Coal Steam Boiler & Steam Turbine',
      utilities: 'Seawater Intake & Desalination, Ash Handling, Coal Unloading Jetty',
      opStatus: 'Active',
      summary: 'Strategic Java-Bali baseload coal-fired power station complex in Cilegon.',
    },
    {
      id: 'fac-paiton',
      code: 'PLT-0012',
      compId: 'comp-pln-np',
      ftId: 'ft-power',
      name: 'Paiton Power Generation Complex (Units 1, 2 & 9)',
      slug: 'paiton-power-generation-complex',
      province: 'East Java',
      city: 'Probolinggo',
      lat: -7.716,
      lon: 113.583,
      products: 'Baseload Electricity',
      cap: '1,460 MW PLN Nusantara Power operated units',
      lines: 'Units 1, 2 (2x400 MW) & Unit 9 (660 MW)',
      tech: 'Pulverized Coal Boilers with Flue Gas Treatment',
      utilities: 'Seawater Cooling, Demineralized Water Plant, Coal Jetty',
      opStatus: 'Active',
      summary: 'Major East Java power generation complex supplying the Java-Bali transmission grid.',
    },
    {
      id: 'fac-kamojang',
      code: 'PLT-0013',
      compId: 'comp-pgeo',
      ftId: 'ft-geothermal',
      name: 'Kamojang Geothermal Steamfield & Power Area',
      slug: 'kamojang-geothermal-area',
      province: 'West Java',
      city: 'Bandung / Garut',
      lat: -7.143,
      lon: 107.796,
      products: 'Geothermal Steam & Renewable Electricity',
      cap: '235 MW total area geothermal capacity',
      lines: 'Dry-Steam Production Wells & Condensing Units',
      tech: 'Dry-Steam Geothermal Turbine & Cooling Towers',
      utilities: 'Brine Reinjection, Non-Condensable Gas (NCG) Abatement',
      opStatus: 'Active',
      summary: 'Indonesia pioneering commercial geothermal field operating in West Java.',
    },
    {
      id: 'fac-cilacap-ru4',
      code: 'PLT-0014',
      compId: 'comp-kpi',
      ftId: 'ft-petro',
      name: 'Refinery Unit IV Cilacap',
      slug: 'refinery-unit-iv-cilacap',
      province: 'Central Java',
      city: 'Cilacap',
      lat: -7.714,
      lon: 109.026,
      products: 'Fuels, LPG, Paraxylene, Benzene, Lube Base Oil',
      cap: '348,000 bpd crude processing capacity',
      lines: 'Fuel Oil Complex I & II, Lube Oil Complex, Paraxylene Plant, RFCC',
      tech: 'Crude Distillation, Residue Fluid Catalytic Cracking, Aromatics',
      utilities: 'Captive Steam & Power, Sour Water Strippers, Marine Oil Terminal',
      opStatus: 'Active',
      summary: 'Indonesia largest integrated crude oil refinery and aromatics complex in Central Java.',
    },
    {
      id: 'fac-balikpapan-ru5',
      code: 'PLT-0015',
      compId: 'comp-kpi',
      ftId: 'ft-petro',
      name: 'Refinery Unit V Balikpapan (RDMP)',
      slug: 'refinery-unit-v-balikpapan',
      province: 'East Kalimantan',
      city: 'Balikpapan',
      lat: -1.264,
      lon: 116.819,
      products: 'Euro-V Fuels, LPG, Propylene',
      cap: 'Upgrading from 260,000 to 360,000 bpd via RDMP',
      lines: 'CDU, Hydrocracker, RFCC, Sulfur Recovery Units',
      tech: 'Refinery Development Master Plan (RDMP) Deep Conversion',
      utilities: 'Flare Gas Recovery, Industrial Water Desalination, Single Point Mooring',
      opStatus: 'Active',
      summary: 'Major Kalimantan oil refinery undergoing capacity and Euro-V fuel quality modernization.',
    },
    {
      id: 'fac-arun-lng',
      code: 'PLT-0016',
      compId: 'comp-pgn',
      ftId: 'ft-lng',
      name: 'Arun LNG Receiving & Regasification Terminal',
      slug: 'arun-lng-regasification-terminal',
      province: 'Aceh',
      city: 'Lhokseumawe',
      lat: 5.226,
      lon: 97.088,
      products: 'Regasified Natural Gas & LNG Hub Storage',
      cap: '~405 MMSCFD regasification capacity',
      lines: 'Cryogenic LNG Storage Tanks & Vaporizer Trains',
      tech: 'Cryogenic LNG Storage & Open-Rack/Submerged Combustion Vaporization',
      utilities: 'Boil-Off Gas Compressors, Seawater Intake, Marine LNG Jetty',
      opStatus: 'Active',
      summary: 'Converted LNG export facility operating as a regional LNG regasification and hub terminal.',
    },
    {
      id: 'fac-krakatau-cilegon',
      code: 'PLT-0017',
      compId: 'comp-krakatau-steel',
      ftId: 'ft-steel',
      name: 'Cilegon Integrated Steelworks',
      slug: 'cilegon-integrated-steelworks',
      province: 'Banten',
      city: 'Cilegon',
      estate: 'Krakatau Industrial Estate Cilegon',
      lat: -6.004,
      lon: 105.987,
      products: 'Hot Rolled Coil, Cold Rolled Coil, Wire Rod',
      cap: 'Multi-million ton flat steel rolling capacity',
      lines: 'HSM #1 & #2, Cold Rolling Mill, Wire Rod Mill',
      tech: 'Electric Arc Furnace & Hot Strip Rolling',
      utilities: 'Industrial Water Network, Oxygen/Nitrogen Plants, Cogeneration',
      opStatus: 'Active',
      summary: 'Flagship flat-steel rolling and processing complex in Cilegon.',
    },
    {
      id: 'fac-narogong-sbi',
      code: 'PLT-0018',
      compId: 'comp-sbi',
      ftId: 'ft-cement',
      name: 'Narogong Cement Plant & Nathabumi Facility',
      slug: 'narogong-cement-plant-bogor',
      province: 'West Java',
      city: 'Bogor',
      lat: -6.453,
      lon: 106.956,
      products: 'Portland Cement, Clinker, RDF Co-Processing',
      cap: '~3.0 Mtpa cement capacity',
      lines: 'Rotary Kiln Lines & Finish Grinding Mills',
      tech: 'Dry Process Rotary Kiln + Alternative Fuel Co-Processing',
      utilities: 'Baghouse Filtration, Waste Sorting & Blending Platform',
      opStatus: 'Active',
      summary: 'Integrated cement manufacturing and industrial waste co-processing complex in Bogor.',
    },
    {
      id: 'fac-citeureup-intp',
      code: 'PLT-0019',
      compId: 'comp-indocement',
      ftId: 'ft-cement',
      name: 'Citeureup Integrated Cement Complex',
      slug: 'citeureup-cement-complex',
      province: 'West Java',
      city: 'Bogor',
      lat: -6.489,
      lon: 106.889,
      products: 'Clinker, Portland & White Cement',
      cap: 'Over 15 Mtpa multi-line cement complex',
      lines: 'Multiple Clinker Kiln Lines (including Plant 14)',
      tech: 'Dry-Process Precalciner Kilns & Vertical Roller Mills',
      utilities: 'Bag Filters, Quarry Crushers, Alternative Fuel Feeding Systems',
      opStatus: 'Active',
      summary: 'One of Southeast Asia largest single-site integrated cement manufacturing complexes.',
    },
    {
      id: 'fac-cikampek-amfg',
      code: 'PLT-0020',
      compId: 'comp-asahimas-glass',
      ftId: 'ft-process',
      name: 'Cikampek Float & Automotive Glass Plant',
      slug: 'cikampek-float-glass-plant',
      province: 'West Java',
      city: 'Karawang',
      estate: 'Bukit Indah Industrial City',
      lat: -6.425,
      lon: 107.445,
      products: 'Float Glass, Automotive Safety Glass',
      cap: 'Continuous float furnace lines',
      lines: 'Float Glass Furnace + Automotive Lamination & Tempering',
      tech: 'Tin-Bath Float Glass Furnace & Annealing Lehr',
      utilities: 'Natural Gas Furnace Firing, Refractory Regenerators, Closed-Loop Cooling Water',
      opStatus: 'Active',
      summary: 'Large-scale float and automotive glass manufacturing facility in Karawang.',
    },
    {
      id: 'fac-bontang-pkt',
      code: 'PLT-0021',
      compId: 'comp-pupuk-kaltim',
      ftId: 'ft-process',
      name: 'Bontang Integrated Ammonia & Urea Complex',
      slug: 'bontang-ammonia-urea-complex',
      province: 'East Kalimantan',
      city: 'Bontang',
      lat: 0.168,
      lon: 117.482,
      products: 'Ammonia, Prilled/Granular Urea, NPK',
      cap: '~2.7 Mtpa Ammonia, ~3.4 Mtpa Urea',
      lines: 'Kaltim-1A, Kaltim-2, Kaltim-3, Kaltim-4, Kaltim-5, NPK',
      tech: 'Natural Gas Steam Reforming & Haber-Bosch Synthesis',
      utilities: 'Coal/Gas Boilers, Seawater Desalination, Ammonia Marine Jetty',
      opStatus: 'Active',
      summary: 'Major integrated nitrogen fertilizer and ammonia complex on East Kalimantan coast.',
    },
    {
      id: 'fac-petrokimia-gresik',
      code: 'PLT-0022',
      compId: 'comp-petrokimia-gresik',
      ftId: 'ft-process',
      name: 'Gresik Fertilizer & Chemical Complex',
      slug: 'gresik-fertilizer-chemical-complex',
      province: 'East Java',
      city: 'Gresik',
      lat: -7.145,
      lon: 112.641,
      products: 'NPK Phonska, Urea, ZA, Sulfuric Acid, Phosphoric Acid',
      cap: 'Over 8 Mtpa combined fertilizer & chemical capacity',
      lines: 'Factories I, II, III (Acid & Chemical Complex)',
      tech: 'Ammonia-Urea Synthesis, Granulation, Contact Sulfuric Acid',
      utilities: 'Brantas & Bengawan Solo Water Treatment Plants, Deepwater Bulk Jetty',
      opStatus: 'Active',
      summary: 'Multi-plant fertilizer, industrial acid, and port terminal complex in Gresik.',
    },
    {
      id: 'fac-perawang-inkp',
      code: 'PLT-0023',
      compId: 'comp-indah-kiat',
      ftId: 'ft-process',
      name: 'Perawang Integrated Pulp & Paper Mill',
      slug: 'perawang-pulp-paper-mill',
      province: 'Riau',
      city: 'Siak',
      lat: 0.665,
      lon: 101.608,
      products: 'Bleached Hardwood Kraft Pulp, Printing & Packaging Paper',
      cap: 'Multi-million ton pulp & paper capacity',
      lines: 'Fiberlines, Chemical Recovery Boilers, Paper Machines',
      tech: 'Kraft Pulping, Oxygen Delignification, ECF Bleaching',
      utilities: 'Black Liquor Recovery Boilers, Large-Scale Process Water & Effluent Treatment',
      opStatus: 'Active',
      summary: 'Integrated kraft pulp and paper mill along the Siak River in Riau.',
    },
    {
      id: 'fac-kerinci-rapp',
      code: 'PLT-0024',
      compId: 'comp-rapp',
      ftId: 'ft-process',
      name: 'Pangkalan Kerinci Pulp, Paper & Viscose Complex',
      slug: 'pangkalan-kerinci-pulp-complex',
      province: 'Riau',
      city: 'Pelalawan',
      lat: 0.391,
      lon: 101.869,
      products: 'Kraft Pulp, PaperOne Paper, Viscose Staple Fiber',
      cap: '2.8+ Mtpa pulp & integrated paper/board lines',
      lines: 'Pulp Fiberlines, Paper Machines, Board Line, APR Viscose',
      tech: 'Kraft Pulping, Chemical Recovery & Biomass Co-Generation',
      utilities: 'Kampar River Water Intake & Treatment, Biological Effluent Polishing, Biomass Power',
      opStatus: 'Active',
      summary: 'Integrated forestry-based pulp, paper, and viscose fiber industrial complex in Riau.',
    },
    {
      id: 'fac-jababeka-wtp',
      code: 'PLT-0025',
      compId: 'comp-jababeka',
      ftId: 'ft-estate',
      name: 'Jababeka Industrial Estate & Water/WWTP Utilities',
      slug: 'jababeka-industrial-estate-utilities',
      province: 'West Java',
      city: 'Bekasi',
      estate: 'Kawasan Industri Jababeka Cikarang',
      lat: -6.292,
      lon: 107.152,
      products: 'Industrial Infrastructure, Treated Water, Centralized Wastewater Treatment',
      cap: '5,600 ha estate footprint with centralized WTP & WWTP',
      lines: 'WTP 1 & WTP 2, Centralized WWTP, Cikarang Dry Port',
      tech: 'Clarification, Rapid Sand Filtration, Biological Activated Sludge WWTP',
      utilities: 'Citarum / Kalimalang Raw Water Supply, Dry Port Rail Link',
      opStatus: 'Active',
      summary: 'Flagship industrial estate in Bekasi operating dedicated industrial water and wastewater utilities.',
    },
    {
      id: 'fac-ppli-nambo',
      code: 'PLT-0026',
      compId: 'comp-ppli',
      ftId: 'ft-water',
      name: 'Klapanunggal Hazardous Waste & Environmental Facility',
      slug: 'klapanunggal-ppli-facility',
      province: 'West Java',
      city: 'Bogor',
      lat: -6.469,
      lon: 106.929,
      products: 'Hazardous Waste Incineration, Stabilization, Industrial Effluent Treatment',
      cap: 'Integrated B3 thermal & physico-chemical treatment hub',
      lines: 'Rotary Kiln Incinerator, Stabilization Unit, Secured Landfill, WWTP',
      tech: 'High-Temperature Rotary Kiln Incineration & Flue Gas Scrubbing',
      utilities: 'Continuous Emission Monitoring (CEMS), Leachate & Effluent Treatment',
      opStatus: 'Active',
      summary: 'Centralized licensed B3 hazardous waste processing and environmental facility serving West Java & national industry.',
    },
    {
      id: 'fac-priok-pelindo',
      code: 'PLT-0027',
      compId: 'comp-pelindo',
      ftId: 'ft-terminal',
      name: 'Tanjung Priok Port & Industrial Bulk Terminals',
      slug: 'tanjung-priok-port-complex',
      province: 'DKI Jakarta',
      city: 'North Jakarta',
      lat: -6.103,
      lon: 106.885,
      products: 'Container, Dry Bulk, Liquid Bulk & Breakbulk Port Handling',
      cap: 'Indonesia largest commercial seaport complex',
      lines: 'JICT, TPK Koja, New Priok (NPCT1), Bulk & Liquid Terminals',
      tech: 'Automated Ship-to-Shore Cranes & Marine Terminal Systems',
      utilities: 'Shore Power, Port Dredging, Tank Farm & Bulk Conveyor Access',
      opStatus: 'Active',
      summary: 'Primary international seaport and bulk industrial gateway serving Greater Jakarta and West Java manufacturing.',
    },
    {
      id: 'fac-bogasari-priok',
      code: 'PLT-0028',
      compId: 'comp-indofood',
      ftId: 'ft-plant',
      name: 'Bogasari Flour Mills Tanjung Priok',
      slug: 'bogasari-flour-mills-tanjung-priok',
      province: 'DKI Jakarta',
      city: 'North Jakarta',
      lat: -6.113,
      lon: 106.898,
      products: 'Wheat Flour, Industrial Baking & Pasta Grades',
      cap: 'One of the world largest single-site flour milling complexes',
      lines: 'Grain Unloading Berth, Silos, Multi-Line Milling Towers',
      tech: 'Pneumatic Grain Handling & Automated Roller Milling',
      utilities: 'Captive Power/Steam, Bulk Marine Jetty, Dust Aspiration & Baghouses',
      opStatus: 'Active',
      summary: 'Flagship wheat milling complex operated by Indofood Bogasari Division in North Jakarta.',
    },
    {
      id: 'fac-smart-marunda',
      code: 'PLT-0029',
      compId: 'comp-smart',
      ftId: 'ft-plant',
      name: 'Marunda Palm Oil Refinery & Oleochemical Complex',
      slug: 'marunda-palm-oil-oleochemical-complex',
      province: 'West Java',
      city: 'Bekasi',
      estate: 'Marunda Center Industrial Estate',
      lat: -6.105,
      lon: 106.974,
      products: 'Refined Bleached Deodorized Palm Oil, Fatty Acids, Biodiesel',
      cap: 'Large-scale palm refining, fractionation & oleochemical complex',
      lines: 'Refining, Dry Fractionation, Oleochemical & Biodiesel Plants',
      tech: 'Continuous Physical Refining & High-Pressure Fat Splitting',
      utilities: 'High-Pressure Steam Boilers, Dissolved Air Flotation WWTP, Dedicated Jetty',
      opStatus: 'Active',
      summary: 'Integrated palm oil refinery, oleochemical, and bulk port complex in Marunda.',
    },
    {
      id: 'fac-astra-sunter',
      code: 'PLT-0030',
      compId: 'comp-astra',
      ftId: 'ft-plant',
      name: 'Sunter & Karawang Automotive Manufacturing Cluster',
      slug: 'astra-sunter-karawang-cluster',
      province: 'DKI Jakarta',
      city: 'North Jakarta',
      lat: -6.143,
      lon: 106.885,
      products: 'Passenger & Commercial Vehicles, Engines, Precision Components',
      cap: 'Multi-plant OEM vehicle assembly & powertrain manufacturing',
      lines: 'Pressing, Welding, Painting, Engine Machining & Final Assembly',
      tech: 'Automated Paint Booths, Robotic Welding & Die Casting',
      utilities: 'Industrial Wastewater Treatment, Compressed Air, HVAC & Solar Rooftop',
      opStatus: 'Active',
      summary: 'Core automotive and industrial component manufacturing cluster anchored in Sunter and West Java.',
    },
  ];

  const insertFac = db.prepare(`
    INSERT OR IGNORE INTO facilities (
      id, plant_code, company_id, facility_type_id, name, slug, province, regency_or_city,
      industrial_estate, latitude, longitude, main_products, capacity_summary, installed_lines,
      process_technology, utilities_systems, operating_status, overview_summary,
      verification_status, is_public_approved, verified_by, verified_at, research_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Verified', 1, ?, ?, ?)
  `);

  const usedPlantCodes = new Set(
    (db.prepare('SELECT plant_code FROM facilities WHERE plant_code IS NOT NULL').all() as Array<{ plant_code: string }>).map(
      (r) => r.plant_code
    )
  );

  for (const f of facilitiesData) {
    const code = usedPlantCodes.has(f.code) ? allocateNextPlantCode(db) : f.code;
    usedPlantCodes.add(code);
    insertFac.run(
      f.id,
      code,
      f.compId,
      f.ftId,
      f.name,
      f.slug,
      f.province,
      f.city,
      f.estate || null,
      f.lat ?? null,
      f.lon ?? null,
      f.products,
      f.cap,
      f.lines,
      f.tech,
      f.utilities,
      f.opStatus,
      f.summary,
      reviewerId,
      new Date().toISOString(),
      researchDate
    );
  }
}
