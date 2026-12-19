import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { applyIncrementalMigrations, seedNationalIndustrialDatabase } from './nationalSeed.ts';
import { applyEpcMigrations, seedEpcIntelligenceDatabase } from './epcSeed.ts';
import { applyCrmMigrations } from './crmMigrations.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'ita_market_intelligence.db');

function openResilientDatabase(): DatabaseSync {
  const initPragmas = (conn: DatabaseSync) => {
    conn.exec('PRAGMA foreign_keys = ON;');
    conn.exec('PRAGMA journal_mode = DELETE;');
    conn.exec('PRAGMA synchronous = NORMAL;');
  };

  try {
    const conn = new DatabaseSync(DB_PATH);
    initPragmas(conn);
    return conn;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.toLowerCase().includes('malformed')) {
      throw err;
    }
    const backupDir = path.join(DATA_DIR, `corrupted_backup_${Date.now()}`);
    fs.mkdirSync(backupDir, { recursive: true });
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      const src = `${DB_PATH}${suffix}`;
      if (fs.existsSync(src)) {
        fs.renameSync(src, path.join(backupDir, path.basename(src)));
      }
    }
    const freshConn = new DatabaseSync(DB_PATH);
    initPragmas(freshConn);
    return freshConn;
  }
}

export const db = openResilientDatabase();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function makeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return `${base || 'record'}-${crypto.randomUUID().slice(0, 8)}`;
}

export function initSchemaAndSeeds(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'lead_researcher', 'researcher', 'reviewer', 'sales_manager', 'viewer')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      schema_name TEXT NOT NULL,
      table_name TEXT NOT NULL,
      record_id TEXT,
      old_values TEXT,
      new_values TEXT,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS market_categories (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      display_order INTEGER NOT NULL UNIQUE CHECK (display_order BETWEEN 1 AND 6),
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS subsectors (
      id TEXT PRIMARY KEY,
      market_category_id TEXT NOT NULL REFERENCES market_categories(id) ON DELETE RESTRICT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE (market_category_id, name)
    );

    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      legal_name TEXT NOT NULL,
      common_name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      corporate_group_name TEXT,
      ownership_type TEXT CHECK (ownership_type IS NULL OR ownership_type IN ('SOE', 'Private Domestic', 'Multinational', 'Joint Venture', 'Publicly Listed', 'Other')),
      headquarters_province TEXT,
      headquarters_city TEXT,
      website_url TEXT,
      overview_summary TEXT,
      operating_status TEXT NOT NULL DEFAULT 'Active' CHECK (operating_status IN ('Active', 'Under Construction', 'Planned', 'Suspended', 'Decommissioned', 'Unknown')),
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      is_public_approved INTEGER NOT NULL DEFAULT 0 CHECK (is_public_approved = 0 OR verification_status = 'Verified'),
      verified_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      verified_at TEXT,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS company_market_links (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      market_category_id TEXT NOT NULL REFERENCES market_categories(id) ON DELETE RESTRICT,
      subsector_id TEXT REFERENCES subsectors(id) ON DELETE RESTRICT,
      is_primary INTEGER NOT NULL DEFAULT 0,
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_cml_with_subsector ON company_market_links (company_id, market_category_id, subsector_id) WHERE subsector_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cml_without_subsector ON company_market_links (company_id, market_category_id) WHERE subsector_id IS NULL;

    CREATE TABLE IF NOT EXISTS facility_types (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      facility_type_id TEXT NOT NULL REFERENCES facility_types(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      province TEXT NOT NULL,
      regency_or_city TEXT,
      industrial_estate TEXT,
      capacity_summary TEXT,
      operating_status TEXT NOT NULL DEFAULT 'Active' CHECK (operating_status IN ('Active', 'Under Construction', 'Planned', 'Care & Maintenance', 'Decommissioned', 'Unknown')),
      overview_summary TEXT,
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      is_public_approved INTEGER NOT NULL DEFAULT 0 CHECK (is_public_approved = 0 OR verification_status = 'Verified'),
      verified_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      verified_at TEXT,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS processes (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      process_name TEXT NOT NULL,
      process_category TEXT,
      description TEXT,
      throughput_notes TEXT,
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS equipment_assets (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      process_id TEXT REFERENCES processes(id) ON DELETE SET NULL,
      asset_name TEXT NOT NULL,
      equipment_category TEXT NOT NULL,
      manufacturer_name TEXT,
      model_or_spec TEXT,
      quantity INTEGER CHECK (quantity IS NULL OR quantity > 0),
      capacity_rating TEXT,
      install_year INTEGER,
      condition_status TEXT DEFAULT 'Unknown' CHECK (condition_status IN ('Operational', 'Refurbished', 'Aging', 'Standby', 'Decommissioned', 'Unknown')),
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY,
      source_url TEXT NOT NULL,
      publisher TEXT NOT NULL,
      title TEXT NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('Corporate Filing', 'Annual Report', 'Government Registry', 'Press Release', 'Technical Paper', 'Industry Media', 'Site Document', 'Other')),
      publication_date TEXT,
      accessed_at TEXT NOT NULL DEFAULT (datetime('now')),
      language_code TEXT NOT NULL DEFAULT 'id',
      license_notes TEXT,
      created_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS evidence_items (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
      document_location TEXT NOT NULL,
      excerpt_text TEXT NOT NULL,
      captured_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL CHECK (entity_type IN ('company', 'facility', 'process', 'equipment_asset', 'capex_project', 'opex_need', 'opportunity')),
      entity_id TEXT NOT NULL,
      claim_field TEXT NOT NULL,
      claim_value TEXT NOT NULL,
      evidence_item_id TEXT NOT NULL REFERENCES evidence_items(id) ON DELETE RESTRICT,
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      is_ai_candidate INTEGER NOT NULL DEFAULT 1,
      confidence_score REAL,
      reviewed_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      review_notes TEXT,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS capex_projects (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      facility_id TEXT REFERENCES facilities(id) ON DELETE SET NULL,
      project_name TEXT NOT NULL,
      project_type TEXT NOT NULL CHECK (project_type IN ('Greenfield', 'Expansion', 'Modernization', 'Retrofit', 'Decarbonization', 'Infrastructure', 'Other')),
      project_stage TEXT NOT NULL CHECK (project_stage IN ('Announced', 'Feasibility', 'Permitting', 'FID', 'EPC Tender', 'Construction', 'Commissioning', 'Completed', 'Cancelled')),
      estimated_value_usd REAL CHECK (estimated_value_usd IS NULL OR estimated_value_usd >= 0),
      target_completion TEXT,
      technical_scope TEXT,
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      is_public_approved INTEGER NOT NULL DEFAULT 0 CHECK (is_public_approved = 0 OR verification_status = 'Verified'),
      verified_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      verified_at TEXT,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS opex_needs (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      facility_id TEXT REFERENCES facilities(id) ON DELETE SET NULL,
      need_title TEXT NOT NULL,
      need_category TEXT NOT NULL CHECK (need_category IN ('Maintenance & Spare Parts', 'Consumables & Chemicals', 'Reliability & Monitoring', 'Water & Effluent Operations', 'Energy Efficiency', 'Compliance & Safety', 'Turnaround Support', 'Other')),
      recurrence TEXT NOT NULL DEFAULT 'Recurring' CHECK (recurrence IN ('Continuous', 'Recurring', 'Turnaround', 'Ad-hoc')),
      technical_details TEXT,
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      verified_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      verified_at TEXT,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS opportunities (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      facility_id TEXT REFERENCES facilities(id) ON DELETE SET NULL,
      capex_project_id TEXT REFERENCES capex_projects(id) ON DELETE SET NULL,
      opex_need_id TEXT REFERENCES opex_needs(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      opportunity_stage TEXT NOT NULL DEFAULT 'Identified' CHECK (opportunity_stage IN ('Identified', 'Qualified', 'Engagement', 'Proposal', 'Negotiation', 'Won', 'Lost', 'On Hold')),
      estimated_value_usd REAL CHECK (estimated_value_usd IS NULL OR estimated_value_usd >= 0),
      owner_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      qualification_notes TEXT,
      verification_status TEXT NOT NULL DEFAULT 'To Verify' CHECK (verification_status IN ('Verified', 'Indicated', 'To Verify', 'Outdated', 'Conflicting')),
      approved_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      approved_at TEXT,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS research_jobs (
      id TEXT PRIMARY KEY,
      job_type TEXT NOT NULL CHECK (job_type IN ('Company Discovery', 'Facility Deep Dive', 'CAPEX Scan', 'OPEX Scan', 'Source Refresh', 'Entity Verification')),
      target_query TEXT NOT NULL,
      market_category_id TEXT REFERENCES market_categories(id) ON DELETE SET NULL,
      company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'Queued' CHECK (status IN ('Queued', 'Running', 'Awaiting Review', 'Completed', 'Failed', 'Cancelled')),
      requested_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      agent_summary TEXT,
      started_at TEXT,
      completed_at TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      research_job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
      agent_name TEXT NOT NULL,
      status TEXT NOT NULL,
      model_provider TEXT,
      model_name TEXT,
      output_summary TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS review_queue (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      claim_id TEXT REFERENCES claims(id) ON DELETE CASCADE,
      review_reason TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 5),
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Review', 'Approved', 'Rejected', 'Flagged Conflicting')),
      decided_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      decision_notes TEXT,
      decided_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS published_insights (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      market_category_id TEXT REFERENCES market_categories(id) ON DELETE SET NULL,
      executive_summary TEXT NOT NULL,
      body_markdown TEXT NOT NULL,
      is_published INTEGER NOT NULL DEFAULT 0,
      authored_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      approved_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      published_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const catCount = (db.prepare('SELECT COUNT(*) AS cnt FROM market_categories').get() as { cnt: number }).cnt;
  if (catCount === 0) {
    seedInitialData();
  }
  applyIncrementalMigrations(db);
  seedNationalIndustrialDatabase(db);
  applyEpcMigrations(db);
  seedEpcIntelligenceDatabase(db);
  applyCrmMigrations(db);
  db.prepare(
    `UPDATE app_users SET full_name = 'Workspace Administrator', updated_at = datetime('now')
     WHERE email = 'admin@ita-asia.co.id' AND full_name = 'PT ITA Workspace Administrator'`
  ).run();
}

function seedInitialData(): void {
  const categories = [
    {
      id: 'mkt-01',
      code: 'MKT-01',
      name: 'Mining & Minerals',
      slug: 'mining-and-minerals',
      description: 'Mining sites, mineral processing, smelters, and refining facilities across Indonesia.',
      display_order: 1,
      subs: [
        ['SUB-01-01', 'Mining Sites', 'mining-sites'],
        ['SUB-01-02', 'Mineral Processing', 'mineral-processing'],
        ['SUB-01-03', 'Smelters', 'smelters'],
        ['SUB-01-04', 'Refining Facilities', 'refining-facilities'],
      ],
    },
    {
      id: 'mkt-02',
      code: 'MKT-02',
      name: 'Power & Energy',
      slug: 'power-and-energy',
      description: 'Power generation, renewable energy, energy infrastructure, and power plant operations.',
      display_order: 2,
      subs: [
        ['SUB-02-01', 'Power Generation', 'power-generation'],
        ['SUB-02-02', 'Renewable Energy', 'renewable-energy'],
        ['SUB-02-03', 'Energy Infrastructure', 'energy-infrastructure'],
        ['SUB-02-04', 'Power Plant Operations', 'power-plant-operations'],
      ],
    },
    {
      id: 'mkt-03',
      code: 'MKT-03',
      name: 'Oil, Gas & Petrochemical',
      slug: 'oil-gas-and-petrochemical',
      description: 'Upstream, midstream, downstream oil & gas, and petrochemical facilities.',
      display_order: 3,
      subs: [
        ['SUB-03-01', 'Upstream', 'oil-gas-upstream'],
        ['SUB-03-02', 'Midstream', 'oil-gas-midstream'],
        ['SUB-03-03', 'Downstream', 'oil-gas-downstream'],
        ['SUB-03-04', 'Petrochemical Facilities', 'petrochemical-facilities'],
      ],
    },
    {
      id: 'mkt-04',
      code: 'MKT-04',
      name: 'Metals, Materials & Building Industries',
      slug: 'metals-materials-and-building',
      description: 'Steel, cement, metals, industrial materials, and building material manufacturing.',
      display_order: 4,
      subs: [
        ['SUB-04-01', 'Steel', 'steel'],
        ['SUB-04-02', 'Cement', 'cement'],
        ['SUB-04-03', 'Metals', 'metals'],
        ['SUB-04-04', 'Industrial Materials', 'industrial-materials'],
        ['SUB-04-05', 'Building Material Manufacturing', 'building-material-manufacturing'],
      ],
    },
    {
      id: 'mkt-05',
      code: 'MKT-05',
      name: 'Process Industries & Manufacturing',
      slug: 'process-industries-and-manufacturing',
      description: 'Chemical processing, pulp and paper, food and beverage, manufacturing, and other process industries.',
      display_order: 5,
      subs: [
        ['SUB-05-01', 'Chemical Processing', 'chemical-processing'],
        ['SUB-05-02', 'Pulp and Paper', 'pulp-and-paper'],
        ['SUB-05-03', 'Food and Beverage', 'food-and-beverage'],
        ['SUB-05-04', 'Manufacturing', 'manufacturing'],
        ['SUB-05-05', 'Other Process Industries', 'other-process-industries'],
      ],
    },
    {
      id: 'mkt-06',
      code: 'MKT-06',
      name: 'Water, Environment & Industrial Infrastructure',
      slug: 'water-environment-and-infrastructure',
      description: 'Water treatment, wastewater treatment, environmental facilities, industrial utilities, and supporting infrastructure.',
      display_order: 6,
      subs: [
        ['SUB-06-01', 'Water Treatment', 'water-treatment'],
        ['SUB-06-02', 'Wastewater Treatment', 'wastewater-treatment'],
        ['SUB-06-03', 'Environmental Facilities', 'environmental-facilities'],
        ['SUB-06-04', 'Industrial Utilities', 'industrial-utilities'],
        ['SUB-06-05', 'Supporting Infrastructure', 'supporting-infrastructure'],
      ],
    },
  ];

  const insertCat = db.prepare(
    'INSERT INTO market_categories (id, code, name, slug, description, display_order) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const insertSub = db.prepare(
    'INSERT INTO subsectors (id, market_category_id, code, name, slug) VALUES (?, ?, ?, ?, ?)'
  );

  for (const cat of categories) {
    insertCat.run(cat.id, cat.code, cat.name, cat.slug, cat.description, cat.display_order);
    for (const [subCode, subName, subSlug] of cat.subs) {
      insertSub.run(subCode.toLowerCase(), cat.id, subCode, subName, subSlug);
    }
  }

  const facilityTypes = [
    ['ft-mine', 'FT-MINE', 'Mine Site'],
    ['ft-smelter', 'FT-SMELTER', 'Smelter / Refinery'],
    ['ft-power', 'FT-POWER', 'Power Plant'],
    ['ft-petro', 'FT-PETRO', 'Refinery / Petrochemical Complex'],
    ['ft-cement', 'FT-CEMENT', 'Cement / Building Materials Plant'],
    ['ft-steel', 'FT-STEEL', 'Steel / Metal Mill'],
    ['ft-process', 'FT-PROCESS', 'Process / Manufacturing Plant'],
    ['ft-water', 'FT-WATER', 'Water / Wastewater Treatment Plant'],
    ['ft-utility', 'FT-UTILITY', 'Industrial Utility / Terminal'],
  ];
  const insertFt = db.prepare('INSERT INTO facility_types (id, code, name) VALUES (?, ?, ?)');
  for (const [id, code, name] of facilityTypes) {
    insertFt.run(id, code, name);
  }

  // Seed default workspace users
  const adminId = 'usr-admin-01';
  const researcherId = 'usr-researcher-01';
  const reviewerId = 'usr-reviewer-01';
  const insertUser = db.prepare(
    'INSERT INTO app_users (id, email, full_name, role, password_hash) VALUES (?, ?, ?, ?, ?)'
  );
  insertUser.run(adminId, 'admin@ita-asia.co.id', 'Workspace Administrator', 'admin', hashPassword('ita-workspace-admin'));
  insertUser.run(researcherId, 'researcher@ita-asia.co.id', 'Senior Industrial Analyst', 'researcher', hashPassword('ita-research-2026'));
  insertUser.run(reviewerId, 'reviewer@ita-asia.co.id', 'Lead Verification Reviewer', 'reviewer', hashPassword('ita-review-2026'));

  // Seed verified public companies & facilities + internal candidate records
  const insertComp = db.prepare(`
    INSERT INTO companies (
      id, legal_name, common_name, slug, corporate_group_name, ownership_type,
      headquarters_province, headquarters_city, website_url, overview_summary,
      operating_status, verification_status, is_public_approved, verified_by, verified_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertComp.run(
    'comp-vale-id',
    'PT Vale Indonesia Tbk',
    'PT Vale Indonesia',
    'pt-vale-indonesia-tbk',
    'MIND ID / Vale Base Metals',
    'Publicly Listed',
    'South Sulawesi',
    'Sorowako',
    'https://www.vale.com/indonesia',
    'Integrated nickel mining and pyrometallurgical matte processing operator in Sulawesi with ongoing HPAL expansion projects.',
    'Active',
    'Verified',
    1,
    reviewerId,
    new Date().toISOString()
  );

  insertComp.run(
    'comp-chandra-asri',
    'PT Chandra Asri Pacific Tbk',
    'Chandra Asri Pacific',
    'pt-chandra-asri-pacific-tbk',
    'Barito Pacific Group',
    'Publicly Listed',
    'Banten',
    'Cilegon',
    'https://www.chandra-asri.com',
    'Integrated petrochemical producer and industrial infrastructure operator serving domestic polymer, chemical, and industrial utility demand.',
    'Active',
    'Verified',
    1,
    reviewerId,
    new Date().toISOString()
  );

  insertComp.run(
    'comp-semen-ind',
    'PT Semen Indonesia (Persero) Tbk',
    'SIG (Semen Indonesia)',
    'pt-semen-indonesia-persero-tbk',
    'State-Owned Enterprise (BUMN)',
    'SOE',
    'DKI Jakarta',
    'South Jakarta',
    'https://www.sig.id',
    'Indonesia largest cement and building materials producer operating integrated clinker plants, grinding stations, and waste-heat recovery utilities.',
    'Active',
    'Verified',
    1,
    reviewerId,
    new Date().toISOString()
  );

  insertComp.run(
    'comp-kaltim-nitrate',
    'PT Kaltim Industrial Ammonia Nusantara',
    'Kaltim Industrial Ammonia',
    'pt-kaltim-industrial-ammonia',
    'East Kalimantan Industrial Holdings',
    'Joint Venture',
    'East Kalimantan',
    'Bontang',
    null,
    'Candidate downstream ammonia and industrial water utility expansion awaiting primary filing verification.',
    'Under Construction',
    'To Verify',
    0,
    null,
    null
  );

  const insertLink = db.prepare(
    'INSERT INTO company_market_links (id, company_id, market_category_id, subsector_id, is_primary, verification_status) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertLink.run('cml-1', 'comp-vale-id', 'mkt-01', 'sub-01-03', 1, 'Verified');
  insertLink.run('cml-2', 'comp-vale-id', 'mkt-02', 'sub-02-02', 0, 'Verified');
  insertLink.run('cml-3', 'comp-chandra-asri', 'mkt-03', 'sub-03-04', 1, 'Verified');
  insertLink.run('cml-4', 'comp-chandra-asri', 'mkt-06', 'sub-06-04', 0, 'Verified');
  insertLink.run('cml-5', 'comp-semen-ind', 'mkt-04', 'sub-04-02', 1, 'Verified');

  const insertFac = db.prepare(`
    INSERT INTO facilities (
      id, company_id, facility_type_id, name, slug, province, regency_or_city,
      industrial_estate, capacity_summary, operating_status, overview_summary,
      verification_status, is_public_approved, verified_by, verified_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertFac.run(
    'fac-sorowako',
    'comp-vale-id',
    'ft-smelter',
    'Sorowako Integrated Nickel Mine & Smelter',
    'sorowako-nickel-smelter',
    'South Sulawesi',
    'East Luwu',
    'Sorowako Operations Block',
    '~75,000 tpa Nickel in Matte',
    'Active',
    'Electric furnace smelting complex supported by captive hydroelectric power plants on the Larona river system.',
    'Verified',
    1,
    reviewerId,
    new Date().toISOString()
  );

  insertFac.run(
    'fac-cilegon-cap',
    'comp-chandra-asri',
    'ft-petro',
    'Ciwandan Naphtha Cracker & Polymer Complex',
    'ciwandan-petrochemical-complex',
    'Banten',
    'Cilegon',
    'Krakatau Industrial Estate Cilegon',
    '900,000 tpa Ethylene Cracker',
    'Active',
    'Integrated olefins, polyethylene, polypropylene, and industrial water/steam utility complex in West Java.',
    'Verified',
    1,
    reviewerId,
    new Date().toISOString()
  );

  insertFac.run(
    'fac-tuban-sig',
    'comp-semen-ind',
    'ft-cement',
    'Tuban Integrated Cement Plant',
    'tuban-integrated-cement-plant',
    'East Java',
    'Tuban',
    'Tuban Quarry & Kiln Zone',
    '4 rotary kiln lines (~14 Mtpa)',
    'Active',
    'Large-scale dry-process clinker production facility with waste heat recovery power generation and RDF co-processing.',
    'Verified',
    1,
    reviewerId,
    new Date().toISOString()
  );

  db.prepare(`
    INSERT INTO processes (id, facility_id, process_name, process_category, description, throughput_notes, verification_status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'proc-1',
    'fac-sorowako',
    'Rotary Kiln Reduction & Electric Furnace Smelting',
    'Pyrometallurgy',
    'Laterite ore drying, calcination in rotary kilns, and smelting in submerged-arc electric furnaces.',
    '4 electric furnaces operational',
    'Verified'
  );

  db.prepare(`
    INSERT INTO equipment_assets (id, facility_id, process_id, asset_name, equipment_category, manufacturer_name, model_or_spec, quantity, capacity_rating, condition_status, verification_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'eq-1',
    'fac-sorowako',
    'proc-1',
    'Submerged-Arc Electric Smelting Furnaces',
    'Furnaces & Thermal Systems',
    'Hatch / Industrial Custom',
    'High-power circular electric matte furnace',
    4,
    '75 MVA class',
    'Operational',
    'Verified'
  );

  db.prepare(`
    INSERT INTO sources (id, source_url, publisher, title, source_type, publication_date, language_code, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'src-1',
    'https://www.vale.com/indonesia',
    'PT Vale Indonesia Tbk',
    'Annual Operations & Sustainability Disclosure',
    'Annual Report',
    '2025-04-15',
    'en',
    researcherId
  );

  db.prepare(`
    INSERT INTO evidence_items (id, source_id, document_location, excerpt_text)
    VALUES (?, ?, ?, ?)
  `).run(
    'ev-1',
    'src-1',
    'Operations Overview, Section 2.1',
    'Sorowako operations integrate open-pit saprolite mining with rotary kiln-electric furnace (RKEF) matte production powered by captive hydro assets.'
  );

  db.prepare(`
    INSERT INTO claims (id, entity_type, entity_id, claim_field, claim_value, evidence_item_id, verification_status, is_ai_candidate, confidence_score, reviewed_by, reviewed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'clm-1',
    'facility',
    'fac-sorowako',
    'capacity_summary',
    '~75,000 tpa Nickel in Matte supported by captive hydro generation',
    'ev-1',
    'Verified',
    0,
    0.98,
    reviewerId,
    new Date().toISOString()
  );

  db.prepare(`
    INSERT INTO capex_projects (id, company_id, facility_id, project_name, project_type, project_stage, estimated_value_usd, target_completion, technical_scope, verification_status, is_public_approved, verified_by, verified_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'capex-1',
    'comp-chandra-asri',
    'fac-cilegon-cap',
    'Cilegon Industrial Effluent Recycling & Demineralized Water Expansion',
    'Modernization',
    'EPC Tender',
    42000000,
    'Q4 2027',
    'Zero-liquid-discharge (ZLD) membrane polishing, reverse osmosis trains, and cooling water recovery infrastructure.',
    'Verified',
    1,
    reviewerId,
    new Date().toISOString()
  );

  db.prepare(`
    INSERT INTO opex_needs (id, company_id, facility_id, need_title, need_category, recurrence, technical_details, verification_status, verified_by, verified_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'opex-1',
    'comp-semen-ind',
    'fac-tuban-sig',
    'Kiln Baghouse Filtration & Induced Draft Fan Wear Components',
    'Maintenance & Spare Parts',
    'Turnaround',
    'High-temperature PTFE filter bags, rotary airlocks, and abrasion-resistant fan liners for scheduled kiln shutdown windows.',
    'Verified',
    reviewerId,
    new Date().toISOString()
  );

  db.prepare(`
    INSERT INTO opportunities (id, company_id, facility_id, capex_project_id, title, opportunity_stage, estimated_value_usd, owner_user_id, qualification_notes, verification_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'opp-1',
    'comp-chandra-asri',
    'fac-cilegon-cap',
    'capex-1',
    'Industrial Water Polishing Skid & Instrumentation Package',
    'Qualified',
    1850000,
    adminId,
    'Aligned with Ciwandan utility modernization scope; technical pre-qualification underway.',
    'Indicated'
  );

  db.prepare(`
    INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    'rev-1',
    'company',
    'comp-kaltim-nitrate',
    'New candidate company record requires primary filing verification',
    2,
    'Pending'
  );

  db.prepare(`
    INSERT INTO published_insights (id, title, slug, market_category_id, executive_summary, body_markdown, is_published, authored_by, approved_by, published_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'ins-1',
    'Downstream Nickel Processing & Captive Utility Demands in Sulawesi',
    'downstream-nickel-utility-demands-sulawesi',
    'mkt-01',
    'Expansion of HPAL and RKEF complexes in Sulawesi is driving long-term industrial demand for high-reliability water treatment, acid neutralization, and steam/power balance-of-plant engineering.',
    'Verified project disclosures across Sorowako and eastern Sulawesi corridors indicate sustained capital allocation toward captive power reliability, tailings water treatment, and refractory/process instrumentation.',
    1,
    researcherId,
    reviewerId,
    new Date().toISOString()
  );

  db.prepare(`
    INSERT INTO published_insights (id, title, slug, market_category_id, executive_summary, body_markdown, is_published, authored_by, approved_by, published_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'ins-2',
    'Industrial Water Recycling & Utility Modernization in West Java Petrochemical Corridors',
    'industrial-water-recycling-cilegon-corridor',
    'mkt-06',
    'Major petrochemical and chemical processors in Cilegon are prioritizing closed-loop demineralized water recovery and effluent compliance retrofits.',
    'Capital projects across Banten industrial estates show increasing technical emphasis on membrane polishing trains, cooling tower blowdown recovery, and automated online water-quality monitoring.',
    1,
    researcherId,
    reviewerId,
    new Date().toISOString()
  );
}
