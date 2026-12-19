import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { runResearchOrchestratorWithGemini } from './server/aiProvider.ts';
import { requireAuth, signAuthToken, type AuthedRequest, type UserRole } from './server/auth.ts';
import { db, initSchemaAndSeeds, makeSlug, verifyPassword } from './server/db.ts';
import { allocateNextCompanyCode, allocateNextPlantCode } from './server/nationalSeed.ts';
import { allocateNextProjectCode } from './server/epcSeed.ts';
import { registerAssistantRoutes } from './server/assistantRoutes.ts';
import { registerCrmRoutes } from './server/crmRoutes.ts';
import {
  calculateCompanyCompleteness,
  escapeCsvCell,
  normalizeCompanyName,
  parseCsvRows,
} from './server/normalization.ts';

dotenv.config();
initSchemaAndSeeds();

const READ_ROLES: UserRole[] = ['admin', 'lead_researcher', 'researcher', 'reviewer', 'sales_manager', 'viewer'];
const RESEARCH_WRITE_ROLES: UserRole[] = ['admin', 'lead_researcher', 'researcher'];
const REVIEW_ROLES: UserRole[] = ['admin', 'lead_researcher', 'reviewer'];
const OPP_WRITE_ROLES: UserRole[] = ['admin', 'lead_researcher', 'sales_manager'];
const ARCHIVE_ROLES: UserRole[] = ['admin', 'lead_researcher'];

function writeAuditLog(params: {
  actorUserId: string;
  action: string;
  schemaName: string;
  tableName: string;
  recordId: string;
  oldValues?: unknown;
  newValues?: unknown;
  reason?: string;
}): void {
  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, action, schema_name, table_name, record_id, old_values, new_values, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.actorUserId,
    params.action,
    params.schemaName,
    params.tableName,
    params.recordId,
    params.oldValues ? JSON.stringify(params.oldValues) : null,
    params.newValues ? JSON.stringify(params.newValues) : null,
    params.reason ?? null
  );
}

interface DuplicateMatch {
  id: string;
  company_code: string | null;
  legal_name: string;
  common_name: string;
  match_reason: string;
}

function findCompanyDuplicates(legalName: string, commonName?: string, previousNames?: string): DuplicateMatch[] {
  const candidates = [legalName, commonName, ...(previousNames ? previousNames.split(';') : [])]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  const normalizedTargets = new Set(candidates.map((c) => normalizeCompanyName(c)).filter(Boolean));
  if (normalizedTargets.size === 0) return [];

  const matches = new Map<string, DuplicateMatch>();
  const allCompanies = db
    .prepare(
      `SELECT id, company_code, legal_name, common_name, normalized_name, previous_names
       FROM companies WHERE archived_at IS NULL`
    )
    .all() as Array<{
    id: string;
    company_code: string | null;
    legal_name: string;
    common_name: string;
    normalized_name: string | null;
    previous_names: string | null;
  }>;

  for (const row of allCompanies) {
    const normLegal = row.normalized_name || normalizeCompanyName(row.legal_name);
    const normCommon = normalizeCompanyName(row.common_name);
    if (normalizedTargets.has(normLegal)) {
      matches.set(row.id, {
        id: row.id,
        company_code: row.company_code,
        legal_name: row.legal_name,
        common_name: row.common_name,
        match_reason: 'Exact normalized legal name match',
      });
      continue;
    }
    if (normalizedTargets.has(normCommon)) {
      matches.set(row.id, {
        id: row.id,
        company_code: row.company_code,
        legal_name: row.legal_name,
        common_name: row.common_name,
        match_reason: 'Exact normalized common name match',
      });
      continue;
    }
    if (row.previous_names) {
      const prevNorms = row.previous_names.split(';').map((s) => normalizeCompanyName(s));
      if (prevNorms.some((p) => p && normalizedTargets.has(p))) {
        matches.set(row.id, {
          id: row.id,
          company_code: row.company_code,
          legal_name: row.legal_name,
          common_name: row.common_name,
          match_reason: 'Matches historical / previous company name',
        });
      }
    }
  }

  const aliases = db
    .prepare(
      `SELECT ca.company_id, ca.alias_name, ca.normalized_alias, c.company_code, c.legal_name, c.common_name
       FROM company_aliases ca
       JOIN companies c ON c.id = ca.company_id
       WHERE c.archived_at IS NULL`
    )
    .all() as Array<{
    company_id: string;
    alias_name: string;
    normalized_alias: string;
    company_code: string | null;
    legal_name: string;
    common_name: string;
  }>;

  for (const al of aliases) {
    if (normalizedTargets.has(al.normalized_alias) && !matches.has(al.company_id)) {
      matches.set(al.company_id, {
        id: al.company_id,
        company_code: al.company_code,
        legal_name: al.legal_name,
        common_name: al.common_name,
        match_reason: `Matches recorded alias (${al.alias_name})`,
      });
    }
  }

  return Array.from(matches.values());
}

function enrichCompanies(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  if (rows.length === 0) return [];
  const linkRows = db
    .prepare(
      `SELECT cml.id, cml.company_id, cml.market_category_id, cml.subsector_id, cml.is_primary,
              mc.code AS market_code, mc.name AS market_name,
              s.code AS subsector_code, s.name AS subsector_name
       FROM company_market_links cml
       JOIN market_categories mc ON mc.id = cml.market_category_id
       LEFT JOIN subsectors s ON s.id = cml.subsector_id
       ORDER BY cml.is_primary DESC, mc.display_order ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const facCounts = db
    .prepare('SELECT company_id, COUNT(*) AS cnt FROM facilities WHERE archived_at IS NULL GROUP BY company_id')
    .all() as Array<{ company_id: string; cnt: number }>;

  const sourceLinks = db
    .prepare(
      `SELECT esl.entity_id, s.id, s.title, s.publisher, s.source_url, s.source_type, s.publication_date, esl.research_date
       FROM entity_source_links esl
       JOIN sources s ON s.id = esl.source_id
       WHERE esl.entity_type = 'company'`
    )
    .all() as Array<Record<string, unknown>>;

  const claimSourceLinks = db
    .prepare(
      `SELECT DISTINCT cl.entity_id, s.id, s.title, s.publisher, s.source_url, s.source_type, s.publication_date
       FROM claims cl
       JOIN evidence_items ei ON ei.id = cl.evidence_item_id
       JOIN sources s ON s.id = ei.source_id
       WHERE cl.entity_type = 'company' AND cl.archived_at IS NULL`
    )
    .all() as Array<Record<string, unknown>>;

  const facCountMap = new Map<string, number>();
  for (const r of facCounts) facCountMap.set(r.company_id, r.cnt);

  return rows.map((row) => {
    const id = String(row.id);
    const links = linkRows.filter((l) => l.company_id === id);
    const directSrcs = sourceLinks.filter((s) => s.entity_id === id);
    const claimSrcs = claimSourceLinks.filter((s) => s.entity_id === id);
    const seenSrc = new Set<string>();
    const combinedSrcs: Array<Record<string, unknown>> = [];
    for (const src of [...directSrcs, ...claimSrcs]) {
      const sid = String(src.id);
      if (!seenSrc.has(sid)) {
        seenSrc.add(sid);
        combinedSrcs.push(src);
      }
    }

    const comp = calculateCompanyCompleteness({
      legal_name: row.legal_name as string | null,
      common_name: row.common_name as string | null,
      corporate_group_name: row.corporate_group_name as string | null,
      ownership_type: row.ownership_type as string | null,
      country_of_origin: row.country_of_origin as string | null,
      business_classification: row.business_classification as string | null,
      main_commodities: row.main_commodities as string | null,
      headquarters_province: row.headquarters_province as string | null,
      website_url: row.website_url as string | null,
      overview_summary: row.overview_summary as string | null,
      has_market_link: links.length > 0,
      has_source: combinedSrcs.length > 0,
    });

    return {
      ...row,
      market_links: links,
      facility_count: facCountMap.get(id) || 0,
      sources: combinedSrcs,
      completeness_score: comp.score,
      missing_fields: comp.missingFields,
    };
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Serve MapLibre GL JS self-contained ES module worker directly (avoids Vite .vite/deps path break)
  const maplibreWorkerPath = path.resolve(
    process.cwd(),
    'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'
  );
  app.get('/vendor/maplibre-gl-worker.mjs', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(maplibreWorkerPath);
  });

  // Server-side proxy for CARTO basemap tiles (keeps CARTO_API_KEY off the client bundle)
  const ALLOWED_CARTO_STYLES = new Set(['light_all', 'voyager']);
  app.get('/api/v1/tiles/carto/:style/:z/:x/:y.png', async (req, res) => {
    const style = String(req.params.style || '');
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    if (
      !ALLOWED_CARTO_STYLES.has(style) ||
      !Number.isInteger(z) ||
      z < 0 ||
      z > 20 ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= 2 ** z ||
      y >= 2 ** z
    ) {
      res.status(400).json({ error: 'Invalid tile coordinates or style.' });
      return;
    }

    const cartoKey = process.env.CARTO_API_KEY?.trim();
    const subdomain = ['a', 'b', 'c'][(x + y) % 3];
    const cartoPath = style === 'voyager' ? 'rastertiles/voyager' : style;
    const upstreamUrl = cartoKey
      ? `https://${subdomain}.basemaps.cartocdn.com/${cartoPath}/${z}/${x}/${y}@2x.png?key=${encodeURIComponent(cartoKey)}`
      : `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

    try {
      const upstream = await fetch(upstreamUrl, {
        headers: { 'User-Agent': 'ITA-Geospatial-Intelligence/1.0' },
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch {
      res.status(502).end();
    }
  });

  // Health
  app.get('/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({
        status: 'ok',
        service: 'ita-imi-api',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ status: 'error', database: 'disconnected' });
    }
  });

  // Auth
  app.post('/api/v1/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Email and password are required.' } });
      return;
    }
    const user = db
      .prepare('SELECT id, email, full_name, role, password_hash, is_active FROM app_users WHERE LOWER(email) = LOWER(?)')
      .get(email.trim()) as
      | { id: string; email: string; full_name: string; role: UserRole; password_hash: string; is_active: number }
      | undefined;

    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: { code: 'HTTP_401', message: 'Invalid email or password.' } });
      return;
    }

    const token = signAuthToken({ id: user.id, email: user.email, full_name: user.full_name, role: user.role });
    res.json({
      access_token: token,
      user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role },
    });
  });

  app.get('/api/v1/auth/me', requireAuth(), (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  // Public Endpoints (Strictly Verified + Publicly Approved)
  app.get('/api/v1/public/markets', (_req, res) => {
    const categories = db
      .prepare('SELECT id, code, name, slug, description, display_order FROM market_categories WHERE is_active = 1 ORDER BY display_order ASC')
      .all() as Array<{ id: string; code: string; name: string; slug: string; description: string; display_order: number }>;
    const subsectors = db
      .prepare('SELECT id, market_category_id, code, name, slug FROM subsectors WHERE is_active = 1 ORDER BY code ASC')
      .all() as Array<{ id: string; market_category_id: string; code: string; name: string; slug: string }>;

    res.json(
      categories.map((cat) => ({
        ...cat,
        subsectors: subsectors.filter((s) => s.market_category_id === cat.id),
      }))
    );
  });

  app.get('/api/v1/public/companies', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const marketCategoryId = typeof req.query.market_category_id === 'string' ? req.query.market_category_id.trim() : '';
    const province = typeof req.query.province === 'string' ? req.query.province.trim() : '';

    let sql = `
      SELECT DISTINCT c.id, c.company_code, c.legal_name, c.common_name, c.slug, c.previous_names,
             c.corporate_group_name, c.entity_role, c.ownership_type, c.country_of_origin,
             c.business_classification, c.main_commodities, c.business_activities,
             c.headquarters_province, c.headquarters_city, c.website_url, c.overview_summary,
             c.operating_status, c.verification_status, c.research_date, c.updated_at
      FROM companies c
      LEFT JOIN company_market_links cml ON cml.company_id = c.id
      WHERE c.archived_at IS NULL AND c.is_public_approved = 1 AND c.verification_status = 'Verified'
    `;
    const params: string[] = [];
    if (search) {
      sql += ` AND (c.common_name LIKE ? OR c.legal_name LIKE ? OR c.corporate_group_name LIKE ? OR c.main_commodities LIKE ? OR c.company_code LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (marketCategoryId) {
      sql += ` AND cml.market_category_id = ?`;
      params.push(marketCategoryId);
    }
    if (province) {
      sql += ` AND c.headquarters_province = ?`;
      params.push(province);
    }
    sql += ` ORDER BY c.common_name ASC`;

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json(enrichCompanies(rows));
  });

  app.get('/api/v1/public/facilities', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const province = typeof req.query.province === 'string' ? req.query.province.trim() : '';
    const facilityTypeId = typeof req.query.facility_type_id === 'string' ? req.query.facility_type_id.trim() : '';
    const marketCategoryId = typeof req.query.market_category_id === 'string' ? req.query.market_category_id.trim() : '';

    let sql = `
      SELECT DISTINCT f.id, f.plant_code, f.company_id, c.common_name AS company_name, c.company_code,
             f.facility_type_id, ft.name AS facility_type_name, f.name, f.slug, f.province, f.regency_or_city,
             f.industrial_estate, f.latitude, f.longitude, f.main_products, f.capacity_summary,
             f.installed_lines, f.process_technology, f.utilities_systems, f.operating_status,
             f.overview_summary, f.verification_status, f.research_date
      FROM facilities f
      JOIN companies c ON c.id = f.company_id
      JOIN facility_types ft ON ft.id = f.facility_type_id
      LEFT JOIN company_market_links cml ON cml.company_id = c.id
      WHERE f.archived_at IS NULL AND f.is_public_approved = 1 AND f.verification_status = 'Verified'
    `;
    const params: string[] = [];
    if (search) {
      sql += ` AND (f.name LIKE ? OR c.common_name LIKE ? OR f.province LIKE ? OR f.main_products LIKE ? OR f.plant_code LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (province) {
      sql += ` AND f.province = ?`;
      params.push(province);
    }
    if (facilityTypeId) {
      sql += ` AND f.facility_type_id = ?`;
      params.push(facilityTypeId);
    }
    if (marketCategoryId) {
      sql += ` AND cml.market_category_id = ?`;
      params.push(marketCategoryId);
    }
    sql += ` ORDER BY f.name ASC`;

    res.json(db.prepare(sql).all(...params));
  });

  app.get('/api/v1/public/stats', (_req, res) => {
    const publicCompanies = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM companies WHERE archived_at IS NULL AND is_public_approved = 1 AND verification_status = 'Verified'`
        )
        .get() as { cnt: number }
    ).cnt;
    const publicFacilities = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM facilities WHERE archived_at IS NULL AND is_public_approved = 1 AND verification_status = 'Verified'`
        )
        .get() as { cnt: number }
    ).cnt;
    const provincesCovered = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT province) AS cnt FROM facilities WHERE archived_at IS NULL AND is_public_approved = 1 AND verification_status = 'Verified'`
        )
        .get() as { cnt: number }
    ).cnt;
    const byCategory = db
      .prepare(
        `SELECT mc.id, mc.code, mc.name,
                COUNT(DISTINCT CASE WHEN c.archived_at IS NULL AND c.is_public_approved = 1 AND c.verification_status = 'Verified' THEN c.id END) AS company_count
         FROM market_categories mc
         LEFT JOIN company_market_links cml ON cml.market_category_id = mc.id
         LEFT JOIN companies c ON c.id = cml.company_id
         GROUP BY mc.id, mc.code, mc.name
         ORDER BY mc.display_order ASC`
      )
      .all();
    res.json({
      public_companies: publicCompanies,
      public_facilities: publicFacilities,
      provinces_covered: provincesCovered,
      by_category: byCategory,
    });
  });

  app.get('/api/v1/public/insights', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT pi.id, pi.title, pi.slug, pi.executive_summary, pi.body_markdown, pi.published_at,
                mc.code AS market_code, mc.name AS market_name
         FROM published_insights pi
         LEFT JOIN market_categories mc ON mc.id = pi.market_category_id
         WHERE pi.is_published = 1
         ORDER BY pi.published_at DESC`
      )
      .all();
    res.json(rows);
  });

  // Workspace — Analytics & Completeness Dashboard
  app.get('/api/v1/workspace/dashboard-metrics', requireAuth(READ_ROLES), (_req, res) => {
    const rawCompanies = db
      .prepare('SELECT * FROM companies WHERE archived_at IS NULL ORDER BY common_name ASC')
      .all() as Array<Record<string, unknown>>;
    const enriched = enrichCompanies(rawCompanies);

    const totalCompanies = enriched.length;
    const totalFacilities = (
      db.prepare('SELECT COUNT(*) AS cnt FROM facilities WHERE archived_at IS NULL').get() as { cnt: number }
    ).cnt;
    const operationalFacilities = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM facilities WHERE archived_at IS NULL AND operating_status = 'Active'")
        .get() as { cnt: number }
    ).cnt;
    const nonOperationalFacilities = totalFacilities - operationalFacilities;

    const corporateGroupsCount = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT corporate_group_name) AS cnt
           FROM companies WHERE archived_at IS NULL AND corporate_group_name IS NOT NULL AND TRIM(corporate_group_name) != ''`
        )
        .get() as { cnt: number }
    ).cnt;
    const corporateRelationshipsCount = (
      db.prepare('SELECT COUNT(*) AS cnt FROM corporate_relationships').get() as { cnt: number }
    ).cnt;
    const subsidiaryCompaniesCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM companies
           WHERE archived_at IS NULL AND entity_role IN ('Subsidiary', 'Joint Venture', 'Operating Company')`
        )
        .get() as { cnt: number }
    ).cnt;

    const verificationCounts: Record<string, number> = {
      Verified: 0,
      Indicated: 0,
      'To Verify': 0,
      Outdated: 0,
      Conflicting: 0,
    };
    let completenessSum = 0;
    const incompleteCompanies: Array<{
      id: string;
      company_code: string | null;
      common_name: string;
      completeness_score: number;
      missing_fields: string[];
    }> = [];

    for (const c of enriched) {
      const vs = String(c.verification_status || 'To Verify');
      verificationCounts[vs] = (verificationCounts[vs] || 0) + 1;
      const score = Number(c.completeness_score || 0);
      completenessSum += score;
      if (score < 100) {
        incompleteCompanies.push({
          id: String(c.id),
          company_code: (c.company_code as string | null) || null,
          common_name: String(c.common_name),
          completeness_score: score,
          missing_fields: (c.missing_fields as string[]) || [],
        });
      }
    }

    const byCategory = db
      .prepare(
        `SELECT mc.id, mc.code, mc.name,
                COUNT(DISTINCT CASE WHEN c.archived_at IS NULL THEN c.id END) AS company_count,
                COUNT(DISTINCT CASE WHEN f.archived_at IS NULL THEN f.id END) AS facility_count
         FROM market_categories mc
         LEFT JOIN company_market_links cml ON cml.market_category_id = mc.id
         LEFT JOIN companies c ON c.id = cml.company_id
         LEFT JOIN facilities f ON f.company_id = c.id
         GROUP BY mc.id, mc.code, mc.name
         ORDER BY mc.display_order ASC`
      )
      .all();

    const byProvince = db
      .prepare(
        `SELECT province, COUNT(*) AS facility_count, COUNT(DISTINCT company_id) AS company_count
         FROM facilities
         WHERE archived_at IS NULL AND province IS NOT NULL AND TRIM(province) != ''
         GROUP BY province
         ORDER BY facility_count DESC, province ASC`
      )
      .all();

    const pendingReviews = (
      db.prepare("SELECT COUNT(*) AS cnt FROM review_queue WHERE status = 'Pending'").get() as { cnt: number }
    ).cnt;

    res.json({
      total_companies: totalCompanies,
      total_facilities: totalFacilities,
      operational_facilities: operationalFacilities,
      non_operational_facilities: nonOperationalFacilities,
      corporate_groups_count: corporateGroupsCount,
      corporate_relationships_count: corporateRelationshipsCount,
      subsidiary_companies_count: subsidiaryCompaniesCount,
      verification_breakdown: verificationCounts,
      average_completeness: totalCompanies > 0 ? Math.round(completenessSum / totalCompanies) : 0,
      incomplete_companies: incompleteCompanies.slice(0, 15),
      by_category: byCategory,
      by_province: byProvince,
      pending_reviews: pendingReviews,
    });
  });

  // Workspace — Companies CRUD + Duplicate Check + Multi-Dimensional Filters
  app.get('/api/v1/workspace/companies', requireAuth(READ_ROLES), (req, res) => {
    const statusFilter = typeof req.query.verification_status === 'string' ? req.query.verification_status.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const marketCategoryId = typeof req.query.market_category_id === 'string' ? req.query.market_category_id.trim() : '';
    const subsectorId = typeof req.query.subsector_id === 'string' ? req.query.subsector_id.trim() : '';
    const corporateGroup = typeof req.query.corporate_group === 'string' ? req.query.corporate_group.trim() : '';
    const countryOfOrigin = typeof req.query.country_of_origin === 'string' ? req.query.country_of_origin.trim() : '';
    const province = typeof req.query.province === 'string' ? req.query.province.trim() : '';
    const operatingStatus = typeof req.query.operating_status === 'string' ? req.query.operating_status.trim() : '';
    const commodity = typeof req.query.commodity === 'string' ? req.query.commodity.trim() : '';

    let sql = `
      SELECT DISTINCT c.*
      FROM companies c
      LEFT JOIN company_market_links cml ON cml.company_id = c.id
      LEFT JOIN facilities f ON f.company_id = c.id AND f.archived_at IS NULL
      WHERE c.archived_at IS NULL
    `;
    const params: string[] = [];
    if (statusFilter) {
      sql += ` AND c.verification_status = ?`;
      params.push(statusFilter);
    }
    if (search) {
      sql += ` AND (c.common_name LIKE ? OR c.legal_name LIKE ? OR c.previous_names LIKE ? OR c.corporate_group_name LIKE ? OR c.company_code LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (marketCategoryId) {
      sql += ` AND cml.market_category_id = ?`;
      params.push(marketCategoryId);
    }
    if (subsectorId) {
      sql += ` AND cml.subsector_id = ?`;
      params.push(subsectorId);
    }
    if (corporateGroup) {
      sql += ` AND c.corporate_group_name LIKE ?`;
      params.push(`%${corporateGroup}%`);
    }
    if (countryOfOrigin) {
      sql += ` AND c.country_of_origin LIKE ?`;
      params.push(`%${countryOfOrigin}%`);
    }
    if (province) {
      sql += ` AND (c.headquarters_province = ? OR f.province = ?)`;
      params.push(province, province);
    }
    if (operatingStatus) {
      sql += ` AND c.operating_status = ?`;
      params.push(operatingStatus);
    }
    if (commodity) {
      sql += ` AND (c.main_commodities LIKE ? OR f.main_products LIKE ?)`;
      params.push(`%${commodity}%`, `%${commodity}%`);
    }
    sql += ` ORDER BY c.company_code ASC, c.updated_at DESC`;

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json(enrichCompanies(rows));
  });

  app.post('/api/v1/workspace/companies/check-duplicate', requireAuth(READ_ROLES), (req, res) => {
    const body = req.body as { legal_name?: string; common_name?: string; previous_names?: string };
    const legal = (body.legal_name || '').trim();
    const common = (body.common_name || '').trim();
    if (!legal && !common) {
      res.json({ normalized_name: '', is_duplicate: false, matches: [] });
      return;
    }
    const matches = findCompanyDuplicates(legal || common, common, body.previous_names);
    res.json({
      normalized_name: normalizeCompanyName(legal || common),
      is_duplicate: matches.length > 0,
      matches,
    });
  });

  app.get('/api/v1/workspace/companies/:id', requireAuth(READ_ROLES), (req, res) => {
    const row = db
      .prepare('SELECT * FROM companies WHERE id = ? AND archived_at IS NULL')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: { code: 'HTTP_404', message: 'Company not found.' } });
      return;
    }
    const [enriched] = enrichCompanies([row]);
    const aliases = db
      .prepare('SELECT * FROM company_aliases WHERE company_id = ? ORDER BY created_at ASC')
      .all(req.params.id);
    const parentRelationships = db
      .prepare(
        `SELECT cr.*, p.company_code AS related_company_code, p.common_name AS related_company_name, p.legal_name AS related_legal_name
         FROM corporate_relationships cr
         JOIN companies p ON p.id = cr.parent_company_id
         WHERE cr.child_company_id = ?`
      )
      .all(req.params.id);
    const childRelationships = db
      .prepare(
        `SELECT cr.*, c.company_code AS related_company_code, c.common_name AS related_company_name, c.legal_name AS related_legal_name
         FROM corporate_relationships cr
         JOIN companies c ON c.id = cr.child_company_id
         WHERE cr.parent_company_id = ?`
      )
      .all(req.params.id);
    const facilities = db
      .prepare(
        `SELECT f.*, ft.name AS facility_type_name
         FROM facilities f
         JOIN facility_types ft ON ft.id = f.facility_type_id
         WHERE f.company_id = ? AND f.archived_at IS NULL
         ORDER BY f.plant_code ASC`
      )
      .all(req.params.id);
    const capexProjects = db
      .prepare('SELECT * FROM capex_projects WHERE company_id = ? AND archived_at IS NULL')
      .all(req.params.id);
    const opexNeeds = db
      .prepare('SELECT * FROM opex_needs WHERE company_id = ? AND archived_at IS NULL')
      .all(req.params.id);
    const opportunities = db
      .prepare('SELECT * FROM opportunities WHERE company_id = ? AND archived_at IS NULL')
      .all(req.params.id);

    res.json({
      ...enriched,
      aliases,
      parent_relationships: parentRelationships,
      child_relationships: childRelationships,
      facilities,
      capex_projects: capexProjects,
      opex_needs: opexNeeds,
      opportunities,
    });
  });

  app.post('/api/v1/workspace/companies', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const legalName = typeof body.legal_name === 'string' ? body.legal_name.trim() : '';
    const commonName = typeof body.common_name === 'string' ? body.common_name.trim() : '';
    if (!legalName || !commonName) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'legal_name and common_name are required.' } });
      return;
    }

    const previousNames = typeof body.previous_names === 'string' ? body.previous_names.trim() : '';
    const duplicates = findCompanyDuplicates(legalName, commonName, previousNames);
    if (duplicates.length > 0) {
      res.status(409).json({
        error: {
          code: 'DUPLICATE_COMPANY',
          message: `Duplicate company detected: ${duplicates[0].common_name} (${duplicates[0].company_code || duplicates[0].id}) — ${duplicates[0].match_reason}.`,
          matches: duplicates,
        },
      });
      return;
    }

    const id = crypto.randomUUID();
    const companyCode = allocateNextCompanyCode(db);
    const slug = `${makeSlug(commonName)}-${companyCode.toLowerCase()}`;
    const normalizedName = normalizeCompanyName(legalName);
    const researchDate =
      typeof body.research_date === 'string' && body.research_date.trim()
        ? body.research_date.trim()
        : new Date().toISOString().slice(0, 10);

    db.prepare(
      `INSERT INTO companies (
        id, company_code, legal_name, common_name, slug, normalized_name, previous_names,
        parent_company_id, corporate_group_name, entity_role, ownership_type, country_of_origin,
        business_classification, main_commodities, business_activities,
        headquarters_province, headquarters_city, website_url, overview_summary,
        operating_status, verification_status, is_public_approved, analyst_notes, research_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify', 0, ?, ?)`
    ).run(
      id,
      companyCode,
      legalName,
      commonName,
      slug,
      normalizedName,
      previousNames || null,
      typeof body.parent_company_id === 'string' && body.parent_company_id ? body.parent_company_id : null,
      typeof body.corporate_group_name === 'string' && body.corporate_group_name.trim() ? body.corporate_group_name.trim() : null,
      typeof body.entity_role === 'string' && body.entity_role.trim() ? body.entity_role.trim() : 'Operating Company',
      typeof body.ownership_type === 'string' && body.ownership_type ? body.ownership_type : null,
      typeof body.country_of_origin === 'string' && body.country_of_origin.trim() ? body.country_of_origin.trim() : 'Indonesia',
      typeof body.business_classification === 'string' && body.business_classification.trim()
        ? body.business_classification.trim()
        : null,
      typeof body.main_commodities === 'string' && body.main_commodities.trim() ? body.main_commodities.trim() : null,
      typeof body.business_activities === 'string' && body.business_activities.trim() ? body.business_activities.trim() : null,
      typeof body.headquarters_province === 'string' && body.headquarters_province.trim() ? body.headquarters_province.trim() : null,
      typeof body.headquarters_city === 'string' && body.headquarters_city.trim() ? body.headquarters_city.trim() : null,
      typeof body.website_url === 'string' && body.website_url.trim() ? body.website_url.trim() : null,
      typeof body.overview_summary === 'string' && body.overview_summary.trim() ? body.overview_summary.trim() : null,
      typeof body.operating_status === 'string' && body.operating_status ? body.operating_status : 'Active',
      typeof body.analyst_notes === 'string' && body.analyst_notes.trim() ? body.analyst_notes.trim() : null,
      researchDate
    );

    if (typeof body.market_category_id === 'string' && body.market_category_id) {
      db.prepare(
        `INSERT OR IGNORE INTO company_market_links (id, company_id, market_category_id, subsector_id, is_primary, verification_status)
         VALUES (?, ?, ?, ?, 1, 'To Verify')`
      ).run(
        crypto.randomUUID(),
        id,
        body.market_category_id,
        typeof body.subsector_id === 'string' && body.subsector_id ? body.subsector_id : null
      );
    }

    if (Array.isArray(body.secondary_market_ids)) {
      for (const secMktId of body.secondary_market_ids) {
        if (typeof secMktId === 'string' && secMktId && secMktId !== body.market_category_id) {
          db.prepare(
            `INSERT OR IGNORE INTO company_market_links (id, company_id, market_category_id, is_primary, verification_status)
             VALUES (?, ?, ?, 0, 'To Verify')`
          ).run(crypto.randomUUID(), id, secMktId);
        }
      }
    }

    db.prepare(
      `INSERT OR IGNORE INTO company_aliases (id, company_id, alias_name, normalized_alias, alias_type)
       VALUES (?, ?, ?, ?, 'Abbreviation')`
    ).run(crypto.randomUUID(), id, commonName, normalizeCompanyName(commonName));

    if (previousNames) {
      for (const p of previousNames.split(';').map((s) => s.trim()).filter(Boolean)) {
        db.prepare(
          `INSERT OR IGNORE INTO company_aliases (id, company_id, alias_name, normalized_alias, alias_type)
           VALUES (?, ?, ?, ?, 'Former Name')`
        ).run(crypto.randomUUID(), id, p, normalizeCompanyName(p));
      }
    }

    if (typeof body.parent_company_id === 'string' && body.parent_company_id && body.parent_company_id !== id) {
      db.prepare(
        `INSERT OR IGNORE INTO corporate_relationships (id, parent_company_id, child_company_id, relationship_type, verification_status)
         VALUES (?, ?, ?, 'Parent-Subsidiary', 'To Verify')`
      ).run(crypto.randomUUID(), body.parent_company_id, id);
    }

    if (typeof body.source_url === 'string' && body.source_url.trim()) {
      const srcId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO sources (id, source_url, publisher, title, source_type, publication_date, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        srcId,
        body.source_url.trim(),
        typeof body.source_publisher === 'string' && body.source_publisher.trim()
          ? body.source_publisher.trim()
          : commonName,
        typeof body.source_title === 'string' && body.source_title.trim()
          ? body.source_title.trim()
          : `${commonName} Corporate Reference`,
        typeof body.source_type === 'string' && body.source_type ? body.source_type : 'Corporate Filing',
        typeof body.publication_date === 'string' && body.publication_date.trim() ? body.publication_date.trim() : null,
        req.user!.id
      );
      db.prepare(
        `INSERT INTO entity_source_links (id, entity_type, entity_id, source_id, research_date)
         VALUES (?, 'company', ?, ?, ?)`
      ).run(crypto.randomUUID(), id, srcId, researchDate);
    }

    db.prepare(
      `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
       VALUES (?, 'company', ?, 'New company record requires verification', 2, 'Pending')`
    ).run(crypto.randomUUID(), id);

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_COMPANY',
      schemaName: 'core',
      tableName: 'companies',
      recordId: id,
      newValues: { company_code: companyCode, common_name: commonName, legal_name: legalName },
    });

    const created = db.prepare('SELECT * FROM companies WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(enrichCompanies([created])[0]);
  });

  app.patch('/api/v1/workspace/companies/:id', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const existing = db
      .prepare('SELECT * FROM companies WHERE id = ? AND archived_at IS NULL')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'HTTP_404', message: 'Company not found.' } });
      return;
    }
    const body = req.body as Record<string, string | null | undefined>;
    const updatedNormalized = body.legal_name ? normalizeCompanyName(body.legal_name) : null;
    db.prepare(
      `UPDATE companies SET
        legal_name = COALESCE(?, legal_name),
        common_name = COALESCE(?, common_name),
        normalized_name = COALESCE(?, normalized_name),
        previous_names = COALESCE(?, previous_names),
        parent_company_id = COALESCE(?, parent_company_id),
        corporate_group_name = COALESCE(?, corporate_group_name),
        entity_role = COALESCE(?, entity_role),
        ownership_type = COALESCE(?, ownership_type),
        country_of_origin = COALESCE(?, country_of_origin),
        business_classification = COALESCE(?, business_classification),
        main_commodities = COALESCE(?, main_commodities),
        business_activities = COALESCE(?, business_activities),
        headquarters_province = COALESCE(?, headquarters_province),
        headquarters_city = COALESCE(?, headquarters_city),
        website_url = COALESCE(?, website_url),
        operating_status = COALESCE(?, operating_status),
        overview_summary = COALESCE(?, overview_summary),
        analyst_notes = COALESCE(?, analyst_notes),
        research_date = COALESCE(?, research_date),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      body.legal_name ?? null,
      body.common_name ?? null,
      updatedNormalized,
      body.previous_names ?? null,
      body.parent_company_id ?? null,
      body.corporate_group_name ?? null,
      body.entity_role ?? null,
      body.ownership_type ?? null,
      body.country_of_origin ?? null,
      body.business_classification ?? null,
      body.main_commodities ?? null,
      body.business_activities ?? null,
      body.headquarters_province ?? null,
      body.headquarters_city ?? null,
      body.website_url ?? null,
      body.operating_status ?? null,
      body.overview_summary ?? null,
      body.analyst_notes ?? null,
      body.research_date ?? null,
      req.params.id
    );
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'UPDATE_COMPANY',
      schemaName: 'core',
      tableName: 'companies',
      recordId: req.params.id,
      oldValues: existing,
      newValues: body,
    });
    const updated = db.prepare('SELECT * FROM companies WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json(enrichCompanies([updated])[0]);
  });

  app.post('/api/v1/workspace/companies/:id/market-links', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as { market_category_id?: string; subsector_id?: string; is_primary?: boolean };
    if (!body.market_category_id) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'market_category_id is required.' } });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT OR IGNORE INTO company_market_links (id, company_id, market_category_id, subsector_id, is_primary, verification_status)
       VALUES (?, ?, ?, ?, ?, 'To Verify')`
    ).run(id, req.params.id, body.market_category_id, body.subsector_id || null, body.is_primary ? 1 : 0);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'LINK_COMPANY_MARKET',
      schemaName: 'core',
      tableName: 'company_market_links',
      recordId: req.params.id,
      newValues: body,
    });
    res.status(201).json({ ok: true });
  });

  app.post('/api/v1/workspace/companies/:id/aliases', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as { alias_name?: string; alias_type?: string };
    if (!body.alias_name || !body.alias_name.trim()) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'alias_name is required.' } });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT OR IGNORE INTO company_aliases (id, company_id, alias_name, normalized_alias, alias_type)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, req.params.id, body.alias_name.trim(), normalizeCompanyName(body.alias_name), body.alias_type || 'Former Name');
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'ADD_COMPANY_ALIAS',
      schemaName: 'core',
      tableName: 'company_aliases',
      recordId: req.params.id,
      newValues: body,
    });
    res.status(201).json({ ok: true });
  });

  app.delete('/api/v1/workspace/companies/:id', requireAuth(ARCHIVE_ROLES), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT id FROM companies WHERE id = ? AND archived_at IS NULL').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: { code: 'HTTP_404', message: 'Company not found.' } });
      return;
    }
    db.prepare(`UPDATE companies SET archived_at = datetime('now'), is_public_approved = 0 WHERE id = ?`).run(
      req.params.id
    );
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'ARCHIVE_COMPANY',
      schemaName: 'core',
      tableName: 'companies',
      recordId: req.params.id,
    });
    res.status(204).send();
  });

  // Corporate Relationships Mapping
  app.get('/api/v1/workspace/corporate-relationships', requireAuth(READ_ROLES), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT cr.*,
                p.company_code AS parent_code, p.common_name AS parent_name, p.legal_name AS parent_legal_name,
                c.company_code AS child_code, c.common_name AS child_name, c.legal_name AS child_legal_name
         FROM corporate_relationships cr
         JOIN companies p ON p.id = cr.parent_company_id
         JOIN companies c ON c.id = cr.child_company_id
         WHERE p.archived_at IS NULL AND c.archived_at IS NULL
         ORDER BY p.common_name ASC, c.common_name ASC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/v1/workspace/corporate-relationships', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as {
      parent_company_id?: string;
      child_company_id?: string;
      relationship_type?: string;
      ownership_pct?: number | string | null;
      notes?: string;
    };
    if (!body.parent_company_id || !body.child_company_id || !body.relationship_type) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'parent_company_id, child_company_id, and relationship_type are required.' },
      });
      return;
    }
    if (body.parent_company_id === body.child_company_id) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'A company cannot be linked as its own parent or subsidiary.' },
      });
      return;
    }
    const reverse = db
      .prepare('SELECT id FROM corporate_relationships WHERE parent_company_id = ? AND child_company_id = ?')
      .get(body.child_company_id, body.parent_company_id);
    if (reverse) {
      res.status(409).json({
        error: { code: 'CYCLE_ERROR', message: 'Circular parent-subsidiary hierarchy detected between these entities.' },
      });
      return;
    }

    const id = crypto.randomUUID();
    const pct =
      body.ownership_pct !== undefined && body.ownership_pct !== null && body.ownership_pct !== ''
        ? Number(body.ownership_pct)
        : null;
    db.prepare(
      `INSERT OR IGNORE INTO corporate_relationships (id, parent_company_id, child_company_id, relationship_type, ownership_pct, notes, verification_status)
       VALUES (?, ?, ?, ?, ?, ?, 'Indicated')`
    ).run(id, body.parent_company_id, body.child_company_id, body.relationship_type, pct, body.notes?.trim() || null);

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_CORPORATE_RELATIONSHIP',
      schemaName: 'core',
      tableName: 'corporate_relationships',
      recordId: id,
      newValues: body,
    });
    res.status(201).json({ id, ok: true });
  });

  app.delete('/api/v1/workspace/corporate-relationships/:id', requireAuth(ARCHIVE_ROLES), (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM corporate_relationships WHERE id = ?').run(req.params.id);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'DELETE_CORPORATE_RELATIONSHIP',
      schemaName: 'core',
      tableName: 'corporate_relationships',
      recordId: req.params.id,
    });
    res.status(204).send();
  });

  // Facility Types & Facilities CRUD
  app.get('/api/v1/workspace/facility-types', requireAuth(READ_ROLES), (_req, res) => {
    res.json(db.prepare('SELECT * FROM facility_types ORDER BY name ASC').all());
  });

  app.get('/api/v1/workspace/facilities', requireAuth(READ_ROLES), (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const companyId = typeof req.query.company_id === 'string' ? req.query.company_id.trim() : '';
    const facilityTypeId = typeof req.query.facility_type_id === 'string' ? req.query.facility_type_id.trim() : '';
    const province = typeof req.query.province === 'string' ? req.query.province.trim() : '';
    const operatingStatus = typeof req.query.operating_status === 'string' ? req.query.operating_status.trim() : '';
    const verificationStatus = typeof req.query.verification_status === 'string' ? req.query.verification_status.trim() : '';

    let sql = `
      SELECT f.*, c.common_name AS company_name, c.company_code, ft.name AS facility_type_name
      FROM facilities f
      JOIN companies c ON c.id = f.company_id
      JOIN facility_types ft ON ft.id = f.facility_type_id
      WHERE f.archived_at IS NULL
    `;
    const params: string[] = [];
    if (search) {
      sql += ` AND (f.name LIKE ? OR c.common_name LIKE ? OR f.main_products LIKE ? OR f.province LIKE ? OR f.plant_code LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (companyId) {
      sql += ` AND f.company_id = ?`;
      params.push(companyId);
    }
    if (facilityTypeId) {
      sql += ` AND f.facility_type_id = ?`;
      params.push(facilityTypeId);
    }
    if (province) {
      sql += ` AND f.province = ?`;
      params.push(province);
    }
    if (operatingStatus) {
      sql += ` AND f.operating_status = ?`;
      params.push(operatingStatus);
    }
    if (verificationStatus) {
      sql += ` AND f.verification_status = ?`;
      params.push(verificationStatus);
    }
    sql += ` ORDER BY f.plant_code ASC, f.updated_at DESC`;

    res.json(db.prepare(sql).all(...params));
  });

  app.post('/api/v1/workspace/facilities', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const province = typeof body.province === 'string' ? body.province.trim() : '';
    if (!body.company_id || !body.facility_type_id || !name || !province) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'company_id, facility_type_id, name, and province are required.' },
      });
      return;
    }

    const dupFac = db
      .prepare('SELECT id, plant_code, name FROM facilities WHERE company_id = ? AND LOWER(name) = LOWER(?) AND archived_at IS NULL')
      .get(String(body.company_id), name) as { id: string; plant_code: string | null; name: string } | undefined;
    if (dupFac) {
      res.status(409).json({
        error: {
          code: 'DUPLICATE_FACILITY',
          message: `Facility "${dupFac.name}" (${dupFac.plant_code || dupFac.id}) already exists for this company.`,
        },
      });
      return;
    }

    const id = crypto.randomUUID();
    const plantCode = allocateNextPlantCode(db);
    const researchDate =
      typeof body.research_date === 'string' && body.research_date.trim()
        ? body.research_date.trim()
        : new Date().toISOString().slice(0, 10);

    db.prepare(
      `INSERT INTO facilities (
        id, plant_code, company_id, operator_company_id, facility_type_id, name, slug,
        province, regency_or_city, full_address, industrial_estate, latitude, longitude,
        main_products, capacity_summary, installed_lines, process_technology, utilities_systems,
        operating_status, overview_summary, technical_notes, analyst_notes, research_date,
        verification_status, is_public_approved
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify', 0)`
    ).run(
      id,
      plantCode,
      String(body.company_id),
      typeof body.operator_company_id === 'string' && body.operator_company_id ? body.operator_company_id : null,
      String(body.facility_type_id),
      name,
      `${makeSlug(name)}-${plantCode.toLowerCase()}`,
      province,
      typeof body.regency_or_city === 'string' && body.regency_or_city.trim() ? body.regency_or_city.trim() : null,
      typeof body.full_address === 'string' && body.full_address.trim() ? body.full_address.trim() : null,
      typeof body.industrial_estate === 'string' && body.industrial_estate.trim() ? body.industrial_estate.trim() : null,
      body.latitude !== undefined && body.latitude !== '' && body.latitude !== null ? Number(body.latitude) : null,
      body.longitude !== undefined && body.longitude !== '' && body.longitude !== null ? Number(body.longitude) : null,
      typeof body.main_products === 'string' && body.main_products.trim() ? body.main_products.trim() : null,
      typeof body.capacity_summary === 'string' && body.capacity_summary.trim() ? body.capacity_summary.trim() : null,
      typeof body.installed_lines === 'string' && body.installed_lines.trim() ? body.installed_lines.trim() : null,
      typeof body.process_technology === 'string' && body.process_technology.trim() ? body.process_technology.trim() : null,
      typeof body.utilities_systems === 'string' && body.utilities_systems.trim() ? body.utilities_systems.trim() : null,
      typeof body.operating_status === 'string' && body.operating_status ? body.operating_status : 'Active',
      typeof body.overview_summary === 'string' && body.overview_summary.trim() ? body.overview_summary.trim() : null,
      typeof body.technical_notes === 'string' && body.technical_notes.trim() ? body.technical_notes.trim() : null,
      typeof body.analyst_notes === 'string' && body.analyst_notes.trim() ? body.analyst_notes.trim() : null,
      researchDate
    );

    db.prepare(
      `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
       VALUES (?, 'facility', ?, 'New facility record requires verification', 2, 'Pending')`
    ).run(crypto.randomUUID(), id);

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_FACILITY',
      schemaName: 'core',
      tableName: 'facilities',
      recordId: id,
      newValues: { plant_code: plantCode, name, province },
    });

    const created = db
      .prepare(
        `SELECT f.*, c.common_name AS company_name, c.company_code, ft.name AS facility_type_name
         FROM facilities f
         JOIN companies c ON c.id = f.company_id
         JOIN facility_types ft ON ft.id = f.facility_type_id
         WHERE f.id = ?`
      )
      .get(id);
    res.status(201).json(created);
  });

  app.patch('/api/v1/workspace/facilities/:id', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const existing = db
      .prepare('SELECT * FROM facilities WHERE id = ? AND archived_at IS NULL')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'HTTP_404', message: 'Facility not found.' } });
      return;
    }
    const body = req.body as Record<string, unknown>;
    db.prepare(
      `UPDATE facilities SET
        name = COALESCE(?, name),
        facility_type_id = COALESCE(?, facility_type_id),
        province = COALESCE(?, province),
        regency_or_city = COALESCE(?, regency_or_city),
        full_address = COALESCE(?, full_address),
        industrial_estate = COALESCE(?, industrial_estate),
        latitude = COALESCE(?, latitude),
        longitude = COALESCE(?, longitude),
        main_products = COALESCE(?, main_products),
        capacity_summary = COALESCE(?, capacity_summary),
        installed_lines = COALESCE(?, installed_lines),
        process_technology = COALESCE(?, process_technology),
        utilities_systems = COALESCE(?, utilities_systems),
        operating_status = COALESCE(?, operating_status),
        overview_summary = COALESCE(?, overview_summary),
        technical_notes = COALESCE(?, technical_notes),
        analyst_notes = COALESCE(?, analyst_notes),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      typeof body.name === 'string' ? body.name.trim() : null,
      typeof body.facility_type_id === 'string' ? body.facility_type_id : null,
      typeof body.province === 'string' ? body.province.trim() : null,
      typeof body.regency_or_city === 'string' ? body.regency_or_city : null,
      typeof body.full_address === 'string' ? body.full_address : null,
      typeof body.industrial_estate === 'string' ? body.industrial_estate : null,
      body.latitude !== undefined && body.latitude !== null && body.latitude !== '' ? Number(body.latitude) : null,
      body.longitude !== undefined && body.longitude !== null && body.longitude !== '' ? Number(body.longitude) : null,
      typeof body.main_products === 'string' ? body.main_products : null,
      typeof body.capacity_summary === 'string' ? body.capacity_summary : null,
      typeof body.installed_lines === 'string' ? body.installed_lines : null,
      typeof body.process_technology === 'string' ? body.process_technology : null,
      typeof body.utilities_systems === 'string' ? body.utilities_systems : null,
      typeof body.operating_status === 'string' ? body.operating_status : null,
      typeof body.overview_summary === 'string' ? body.overview_summary : null,
      typeof body.technical_notes === 'string' ? body.technical_notes : null,
      typeof body.analyst_notes === 'string' ? body.analyst_notes : null,
      req.params.id
    );
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'UPDATE_FACILITY',
      schemaName: 'core',
      tableName: 'facilities',
      recordId: req.params.id,
      oldValues: existing,
      newValues: body,
    });
    res.json(
      db
        .prepare(
          `SELECT f.*, c.common_name AS company_name, c.company_code, ft.name AS facility_type_name
           FROM facilities f
           JOIN companies c ON c.id = f.company_id
           JOIN facility_types ft ON ft.id = f.facility_type_id
           WHERE f.id = ?`
        )
        .get(req.params.id)
    );
  });

  app.delete('/api/v1/workspace/facilities/:id', requireAuth(ARCHIVE_ROLES), (req: AuthedRequest, res) => {
    db.prepare(`UPDATE facilities SET archived_at = datetime('now'), is_public_approved = 0 WHERE id = ?`).run(
      req.params.id
    );
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'ARCHIVE_FACILITY',
      schemaName: 'core',
      tableName: 'facilities',
      recordId: req.params.id,
    });
    res.status(204).send();
  });

  // Export & Import (CSV / JSON)
  app.get('/api/v1/workspace/export', requireAuth(READ_ROLES), (req, res) => {
    const scopeParam = typeof req.query.scope === 'string' ? req.query.scope : 'companies';
    const format = req.query.format === 'csv' ? 'csv' : 'json';

    if (scopeParam === 'epc_contractors') {
      const rows = db
        .prepare(
          `SELECT c.company_code, c.legal_name, c.common_name, c.corporate_group_name, c.ownership_type,
                  c.country_of_origin, c.headquarters_province, c.headquarters_city, c.website_url,
                  ep.contractor_role, ep.contractor_tier, ep.tier_rationale, ep.indonesian_legal_entity,
                  ep.indonesia_office_presence, ep.epc_capabilities_summary, ep.main_clients,
                  ep.verification_status, ep.last_updated
           FROM epc_profiles ep
           JOIN companies c ON c.id = ep.company_id
           WHERE c.archived_at IS NULL
           ORDER BY CASE ep.contractor_tier WHEN 'Tier A' THEN 1 WHEN 'Tier B' THEN 2 ELSE 3 END, c.common_name ASC`
        )
        .all() as Array<Record<string, unknown>>;
      if (format === 'json') {
        res.setHeader('Content-Disposition', 'attachment; filename="ita-indonesia-epc-contractors.json"');
        res.json(rows);
        return;
      }
      const headers = [
        'company_code',
        'legal_name',
        'common_name',
        'corporate_group_name',
        'ownership_type',
        'country_of_origin',
        'headquarters_province',
        'headquarters_city',
        'website_url',
        'contractor_role',
        'contractor_tier',
        'tier_rationale',
        'indonesian_legal_entity',
        'indonesia_office_presence',
        'epc_capabilities_summary',
        'main_clients',
        'verification_status',
        'last_updated',
      ];
      const csvLines = [headers.join(','), ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(','))];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ita-indonesia-epc-contractors.csv"');
      res.send(csvLines.join('\n'));
      return;
    }

    if (scopeParam === 'epc_projects') {
      const rows = db
        .prepare(
          `SELECT pr.project_code, c.company_code AS contractor_code, c.common_name AS contractor_name,
                  pr.owner_name_text, pr.project_name, mc.code AS market_code, ec.code AS epc_category_code,
                  pr.project_location, pr.contract_type, pr.project_value_disclosed, pr.execution_period,
                  pr.project_status, pr.contractor_role, pr.source_url, pr.verification_status
           FROM epc_project_references pr
           JOIN companies c ON c.id = pr.contractor_company_id
           JOIN market_categories mc ON mc.id = pr.market_category_id
           LEFT JOIN epc_contractor_categories ec ON ec.id = pr.epc_category_id
           ORDER BY pr.project_code ASC`
        )
        .all() as Array<Record<string, unknown>>;
      if (format === 'json') {
        res.setHeader('Content-Disposition', 'attachment; filename="ita-indonesia-epc-projects.json"');
        res.json(rows);
        return;
      }
      const headers = [
        'project_code',
        'contractor_code',
        'contractor_name',
        'owner_name_text',
        'project_name',
        'market_code',
        'epc_category_code',
        'project_location',
        'contract_type',
        'project_value_disclosed',
        'execution_period',
        'project_status',
        'contractor_role',
        'source_url',
        'verification_status',
      ];
      const csvLines = [headers.join(','), ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(','))];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ita-indonesia-epc-projects.csv"');
      res.send(csvLines.join('\n'));
      return;
    }

    const scope = scopeParam === 'facilities' ? 'facilities' : 'companies';

    if (scope === 'companies') {
      const rows = enrichCompanies(
        db.prepare('SELECT * FROM companies WHERE archived_at IS NULL ORDER BY company_code ASC').all() as Array<
          Record<string, unknown>
        >
      );
      if (format === 'json') {
        res.setHeader('Content-Disposition', 'attachment; filename="ita-indonesia-companies.json"');
        res.json(rows);
        return;
      }
      const headers = [
        'company_code',
        'legal_name',
        'common_name',
        'previous_names',
        'corporate_group_name',
        'entity_role',
        'ownership_type',
        'country_of_origin',
        'business_classification',
        'market_categories',
        'main_commodities',
        'headquarters_province',
        'headquarters_city',
        'website_url',
        'operating_status',
        'verification_status',
        'completeness_score',
        'research_date',
      ];
      const csvLines = [
        headers.join(','),
        ...rows.map((r) => {
          const links = Array.isArray(r.market_links)
            ? (r.market_links as Array<{ market_code?: string; market_name?: string }>)
                .map((l) => `${l.market_code || ''} ${l.market_name || ''}`.trim())
                .join(' | ')
            : '';
          const vals = headers.map((h) => (h === 'market_categories' ? links : r[h]));
          return vals.map(escapeCsvCell).join(',');
        }),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ita-indonesia-companies.csv"');
      res.send(csvLines.join('\n'));
      return;
    }

    const facRows = db
      .prepare(
        `SELECT f.*, c.company_code, c.common_name AS company_name, ft.name AS facility_type_name
         FROM facilities f
         JOIN companies c ON c.id = f.company_id
         JOIN facility_types ft ON ft.id = f.facility_type_id
         WHERE f.archived_at IS NULL
         ORDER BY f.plant_code ASC`
      )
      .all() as Array<Record<string, unknown>>;

    if (format === 'json') {
      res.setHeader('Content-Disposition', 'attachment; filename="ita-indonesia-facilities.json"');
      res.json(facRows);
      return;
    }
    const headers = [
      'plant_code',
      'company_code',
      'company_name',
      'name',
      'facility_type_name',
      'province',
      'regency_or_city',
      'industrial_estate',
      'latitude',
      'longitude',
      'main_products',
      'capacity_summary',
      'installed_lines',
      'process_technology',
      'utilities_systems',
      'operating_status',
      'verification_status',
      'research_date',
    ];
    const csvLines = [
      headers.join(','),
      ...facRows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ita-indonesia-facilities.csv"');
    res.send(csvLines.join('\n'));
  });

  app.post('/api/v1/workspace/import', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as {
      scope?: 'companies' | 'facilities';
      format?: 'csv' | 'json';
      payload?: string | Array<Record<string, unknown>>;
    };
    const scope = body.scope === 'facilities' ? 'facilities' : 'companies';
    let records: Array<Record<string, unknown>> = [];

    try {
      if (typeof body.payload === 'string') {
        if (body.format === 'json' || body.payload.trim().startsWith('[')) {
          const parsed = JSON.parse(body.payload);
          if (!Array.isArray(parsed)) throw new Error('JSON import payload must be an array of records.');
          records = parsed;
        } else {
          records = parseCsvRows(body.payload);
        }
      } else if (Array.isArray(body.payload)) {
        records = body.payload;
      }
    } catch (err) {
      res.status(422).json({
        error: { code: 'IMPORT_PARSE_ERROR', message: err instanceof Error ? err.message : 'Unable to parse payload.' },
      });
      return;
    }

    if (records.length === 0) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'No import records detected in payload.' } });
      return;
    }

    let created = 0;
    let duplicatesSkipped = 0;
    let errors = 0;
    const details: Array<{ row: number; name: string; status: 'created' | 'duplicate' | 'error'; message: string }> = [];

    if (scope === 'companies') {
      records.forEach((rec, idx) => {
        const legal = String(rec.legal_name || '').trim();
        const common = String(rec.common_name || legal).trim();
        if (!legal) {
          errors += 1;
          details.push({ row: idx + 1, name: common || '(empty)', status: 'error', message: 'Missing legal_name' });
          return;
        }
        const prev = typeof rec.previous_names === 'string' ? rec.previous_names : '';
        const dups = findCompanyDuplicates(legal, common, prev);
        if (dups.length > 0) {
          duplicatesSkipped += 1;
          details.push({
            row: idx + 1,
            name: common,
            status: 'duplicate',
            message: `Skipped duplicate of ${dups[0].common_name} (${dups[0].company_code || dups[0].id})`,
          });
          return;
        }

        const id = crypto.randomUUID();
        const companyCode = allocateNextCompanyCode(db);
        const slug = `${makeSlug(common)}-${companyCode.toLowerCase()}`;
        db.prepare(
          `INSERT INTO companies (
            id, company_code, legal_name, common_name, slug, normalized_name, previous_names,
            corporate_group_name, entity_role, ownership_type, country_of_origin,
            business_classification, main_commodities, headquarters_province, headquarters_city,
            website_url, overview_summary, operating_status, verification_status, is_public_approved, research_date
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify', 0, ?)`
        ).run(
          id,
          companyCode,
          legal,
          common,
          slug,
          normalizeCompanyName(legal),
          prev || null,
          rec.corporate_group_name ? String(rec.corporate_group_name) : null,
          rec.entity_role ? String(rec.entity_role) : 'Operating Company',
          rec.ownership_type ? String(rec.ownership_type) : null,
          rec.country_of_origin ? String(rec.country_of_origin) : 'Indonesia',
          rec.business_classification ? String(rec.business_classification) : null,
          rec.main_commodities ? String(rec.main_commodities) : null,
          rec.headquarters_province ? String(rec.headquarters_province) : null,
          rec.headquarters_city ? String(rec.headquarters_city) : null,
          rec.website_url ? String(rec.website_url) : null,
          rec.overview_summary ? String(rec.overview_summary) : null,
          rec.operating_status ? String(rec.operating_status) : 'Active',
          new Date().toISOString().slice(0, 10)
        );
        if (rec.market_category_id) {
          db.prepare(
            `INSERT OR IGNORE INTO company_market_links (id, company_id, market_category_id, is_primary, verification_status)
             VALUES (?, ?, ?, 1, 'To Verify')`
          ).run(crypto.randomUUID(), id, String(rec.market_category_id));
        }
        db.prepare(
          `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
           VALUES (?, 'company', ?, 'Imported company record requires verification', 3, 'Pending')`
        ).run(crypto.randomUUID(), id);
        created += 1;
        details.push({ row: idx + 1, name: common, status: 'created', message: `Created as ${companyCode} (To Verify)` });
      });
    } else {
      records.forEach((rec, idx) => {
        const name = String(rec.name || '').trim();
        const province = String(rec.province || '').trim();
        const companyLookup = String(rec.company_id || rec.company_code || rec.company_name || '').trim();
        if (!name || !province || !companyLookup) {
          errors += 1;
          details.push({ row: idx + 1, name: name || '(empty)', status: 'error', message: 'Missing name, province, or company reference' });
          return;
        }
        const comp = db
          .prepare(
            `SELECT id, common_name FROM companies
             WHERE archived_at IS NULL AND (id = ? OR company_code = ? OR LOWER(common_name) = LOWER(?) OR LOWER(legal_name) = LOWER(?))`
          )
          .get(companyLookup, companyLookup, companyLookup, companyLookup) as { id: string; common_name: string } | undefined;
        if (!comp) {
          errors += 1;
          details.push({ row: idx + 1, name, status: 'error', message: `Parent company "${companyLookup}" not found` });
          return;
        }
        const existingFac = db
          .prepare('SELECT id, plant_code FROM facilities WHERE company_id = ? AND LOWER(name) = LOWER(?) AND archived_at IS NULL')
          .get(comp.id, name) as { id: string; plant_code: string | null } | undefined;
        if (existingFac) {
          duplicatesSkipped += 1;
          details.push({
            row: idx + 1,
            name,
            status: 'duplicate',
            message: `Already exists as ${existingFac.plant_code || existingFac.id} under ${comp.common_name}`,
          });
          return;
        }

        const id = crypto.randomUUID();
        const plantCode = allocateNextPlantCode(db);
        const ftId = rec.facility_type_id ? String(rec.facility_type_id) : 'ft-plant';
        db.prepare(
          `INSERT INTO facilities (
            id, plant_code, company_id, facility_type_id, name, slug, province, regency_or_city,
            main_products, capacity_summary, process_technology, utilities_systems, operating_status,
            verification_status, is_public_approved, research_date
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify', 0, ?)`
        ).run(
          id,
          plantCode,
          comp.id,
          ftId,
          name,
          `${makeSlug(name)}-${plantCode.toLowerCase()}`,
          province,
          rec.regency_or_city ? String(rec.regency_or_city) : null,
          rec.main_products ? String(rec.main_products) : null,
          rec.capacity_summary ? String(rec.capacity_summary) : null,
          rec.process_technology ? String(rec.process_technology) : null,
          rec.utilities_systems ? String(rec.utilities_systems) : null,
          rec.operating_status ? String(rec.operating_status) : 'Active',
          new Date().toISOString().slice(0, 10)
        );
        db.prepare(
          `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
           VALUES (?, 'facility', ?, 'Imported facility record requires verification', 3, 'Pending')`
        ).run(crypto.randomUUID(), id);
        created += 1;
        details.push({ row: idx + 1, name, status: 'created', message: `Created as ${plantCode} under ${comp.common_name}` });
      });
    }

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'IMPORT_DATABASE_RECORDS',
      schemaName: 'core',
      tableName: scope,
      recordId: scope,
      newValues: { created, duplicates_skipped: duplicatesSkipped, errors },
    });

    res.status(201).json({ created, duplicates_skipped: duplicatesSkipped, errors, details });
  });

  // Processes & Installed Equipment Assets
  app.get('/api/v1/workspace/processes', requireAuth(READ_ROLES), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT p.*, f.name AS facility_name
           FROM processes p JOIN facilities f ON f.id = p.facility_id
           WHERE p.archived_at IS NULL ORDER BY p.created_at DESC`
        )
        .all()
    );
  });

  app.post('/api/v1/workspace/processes', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, string | undefined>;
    if (!body.facility_id || !body.process_name) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'facility_id and process_name are required.' } });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO processes (id, facility_id, process_name, process_category, description, throughput_notes, verification_status)
       VALUES (?, ?, ?, ?, ?, ?, 'To Verify')`
    ).run(id, body.facility_id, body.process_name.trim(), body.process_category || null, body.description || null, body.throughput_notes || null);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_PROCESS',
      schemaName: 'core',
      tableName: 'processes',
      recordId: id,
    });
    res.status(201).json(db.prepare('SELECT * FROM processes WHERE id = ?').get(id));
  });

  app.get('/api/v1/workspace/equipment-assets', requireAuth(READ_ROLES), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT e.*, f.name AS facility_name
           FROM equipment_assets e JOIN facilities f ON f.id = e.facility_id
           WHERE e.archived_at IS NULL ORDER BY e.created_at DESC`
        )
        .all()
    );
  });

  app.post('/api/v1/workspace/equipment-assets', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    if (!body.facility_id || !body.asset_name || !body.equipment_category) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'facility_id, asset_name, and equipment_category are required.' },
      });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO equipment_assets (
        id, facility_id, process_id, asset_name, equipment_category, manufacturer_name,
        model_or_spec, quantity, capacity_rating, condition_status, verification_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify')`
    ).run(
      id,
      String(body.facility_id),
      body.process_id ? String(body.process_id) : null,
      String(body.asset_name).trim(),
      String(body.equipment_category).trim(),
      body.manufacturer_name ? String(body.manufacturer_name) : null,
      body.model_or_spec ? String(body.model_or_spec) : null,
      body.quantity ? Number(body.quantity) : null,
      body.capacity_rating ? String(body.capacity_rating) : null,
      body.condition_status ? String(body.condition_status) : 'Unknown'
    );
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_EQUIPMENT_ASSET',
      schemaName: 'core',
      tableName: 'equipment_assets',
      recordId: id,
    });
    res.status(201).json(db.prepare('SELECT * FROM equipment_assets WHERE id = ?').get(id));
  });

  // Sources, Evidence & Claims
  app.get('/api/v1/workspace/sources', requireAuth(READ_ROLES), (_req, res) => {
    res.json(db.prepare('SELECT * FROM sources ORDER BY created_at DESC').all());
  });

  app.post('/api/v1/workspace/sources', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, string | undefined>;
    if (!body.source_url || !body.publisher || !body.title || !body.source_type) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'source_url, publisher, title, and source_type are required.' } });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO sources (id, source_url, publisher, title, source_type, publication_date, language_code, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      body.source_url.trim(),
      body.publisher.trim(),
      body.title.trim(),
      body.source_type,
      body.publication_date || null,
      body.language_code || 'id',
      req.user!.id
    );
    res.status(201).json(db.prepare('SELECT * FROM sources WHERE id = ?').get(id));
  });

  app.get('/api/v1/workspace/evidence', requireAuth(READ_ROLES), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT e.*, s.title AS source_title, s.publisher, s.source_url
           FROM evidence_items e JOIN sources s ON s.id = e.source_id
           ORDER BY e.captured_at DESC`
        )
        .all()
    );
  });

  app.post('/api/v1/workspace/evidence', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, string | undefined>;
    if (!body.source_id || !body.document_location || !body.excerpt_text) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'source_id, document_location, and excerpt_text are required.' } });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO evidence_items (id, source_id, document_location, excerpt_text) VALUES (?, ?, ?, ?)`
    ).run(id, body.source_id, body.document_location.trim(), body.excerpt_text.trim());
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_EVIDENCE_ITEM',
      schemaName: 'research',
      tableName: 'evidence_items',
      recordId: id,
    });
    res.status(201).json(db.prepare('SELECT * FROM evidence_items WHERE id = ?').get(id));
  });

  app.get('/api/v1/workspace/claims', requireAuth(READ_ROLES), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT cl.*, e.document_location, e.excerpt_text, s.title AS source_title, s.publisher
           FROM claims cl
           JOIN evidence_items e ON e.id = cl.evidence_item_id
           JOIN sources s ON s.id = e.source_id
           WHERE cl.archived_at IS NULL
           ORDER BY cl.created_at DESC`
        )
        .all()
    );
  });

  app.post('/api/v1/workspace/claims', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    if (!body.entity_type || !body.entity_id || !body.claim_field || !body.claim_value || !body.evidence_item_id) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'entity_type, entity_id, claim_field, claim_value, and evidence_item_id are required.' },
      });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO claims (id, entity_type, entity_id, claim_field, claim_value, evidence_item_id, verification_status, is_ai_candidate)
       VALUES (?, ?, ?, ?, ?, ?, 'To Verify', 0)`
    ).run(
      id,
      String(body.entity_type),
      String(body.entity_id),
      String(body.claim_field),
      String(body.claim_value),
      String(body.evidence_item_id)
    );
    db.prepare(
      `INSERT INTO review_queue (id, entity_type, entity_id, claim_id, review_reason, priority, status)
       VALUES (?, ?, ?, ?, ?, 2, 'Pending')`
    ).run(crypto.randomUUID(), String(body.entity_type), String(body.entity_id), id, `Verify claim: ${String(body.claim_field)}`);

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_CLAIM',
      schemaName: 'research',
      tableName: 'claims',
      recordId: id,
    });
    res.status(201).json(db.prepare('SELECT * FROM claims WHERE id = ?').get(id));
  });

  // Intelligence — CAPEX, OPEX, Opportunities
  app.get('/api/v1/intelligence/capex-projects', requireAuth(READ_ROLES), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT cp.*, c.common_name AS company_name, f.name AS facility_name
           FROM capex_projects cp
           JOIN companies c ON c.id = cp.company_id
           LEFT JOIN facilities f ON f.id = cp.facility_id
           WHERE cp.archived_at IS NULL
           ORDER BY cp.updated_at DESC`
        )
        .all()
    );
  });

  app.post('/api/v1/intelligence/capex-projects', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    if (!body.company_id || !body.project_name || !body.project_type || !body.project_stage) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'company_id, project_name, project_type, and project_stage are required.' },
      });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO capex_projects (
        id, company_id, facility_id, project_name, project_type, project_stage,
        estimated_value_usd, target_completion, technical_scope, verification_status, is_public_approved
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify', 0)`
    ).run(
      id,
      String(body.company_id),
      body.facility_id ? String(body.facility_id) : null,
      String(body.project_name).trim(),
      String(body.project_type),
      String(body.project_stage),
      body.estimated_value_usd !== undefined && body.estimated_value_usd !== '' ? Number(body.estimated_value_usd) : null,
      body.target_completion ? String(body.target_completion) : null,
      body.technical_scope ? String(body.technical_scope) : null
    );
    db.prepare(
      `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
       VALUES (?, 'capex_project', ?, 'Verify CAPEX project scope & investment estimate', 1, 'Pending')`
    ).run(crypto.randomUUID(), id, id);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_CAPEX_PROJECT',
      schemaName: 'intelligence',
      tableName: 'capex_projects',
      recordId: id,
    });
    res.status(201).json(db.prepare('SELECT * FROM capex_projects WHERE id = ?').get(id));
  });

  app.get('/api/v1/intelligence/opex-needs', requireAuth(READ_ROLES), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT o.*, c.common_name AS company_name, f.name AS facility_name
           FROM opex_needs o
           JOIN companies c ON c.id = o.company_id
           LEFT JOIN facilities f ON f.id = o.facility_id
           WHERE o.archived_at IS NULL
           ORDER BY o.updated_at DESC`
        )
        .all()
    );
  });

  app.post('/api/v1/intelligence/opex-needs', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    if (!body.company_id || !body.need_title || !body.need_category) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'company_id, need_title, and need_category are required.' },
      });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO opex_needs (
        id, company_id, facility_id, need_title, need_category, recurrence, technical_details, verification_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'To Verify')`
    ).run(
      id,
      String(body.company_id),
      body.facility_id ? String(body.facility_id) : null,
      String(body.need_title).trim(),
      String(body.need_category),
      body.recurrence ? String(body.recurrence) : 'Recurring',
      body.technical_details ? String(body.technical_details) : null
    );
    db.prepare(
      `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
       VALUES (?, 'opex_need', ?, 'Verify operational OPEX requirement', 2, 'Pending')`
    ).run(crypto.randomUUID(), id, id);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_OPEX_NEED',
      schemaName: 'intelligence',
      tableName: 'opex_needs',
      recordId: id,
    });
    res.status(201).json(db.prepare('SELECT * FROM opex_needs WHERE id = ?').get(id));
  });

  app.get('/api/v1/intelligence/opportunities', requireAuth(READ_ROLES), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT opp.*, c.common_name AS company_name, f.name AS facility_name
           FROM opportunities opp
           JOIN companies c ON c.id = opp.company_id
           LEFT JOIN facilities f ON f.id = opp.facility_id
           WHERE opp.archived_at IS NULL
           ORDER BY opp.updated_at DESC`
        )
        .all()
    );
  });

  app.post('/api/v1/intelligence/opportunities', requireAuth(OPP_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    if (!body.company_id || !body.title) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'company_id and title are required.' } });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO opportunities (
        id, company_id, facility_id, capex_project_id, opex_need_id, title,
        opportunity_stage, estimated_value_usd, owner_user_id, qualification_notes, verification_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify')`
    ).run(
      id,
      String(body.company_id),
      body.facility_id ? String(body.facility_id) : null,
      body.capex_project_id ? String(body.capex_project_id) : null,
      body.opex_need_id ? String(body.opex_need_id) : null,
      String(body.title).trim(),
      body.opportunity_stage ? String(body.opportunity_stage) : 'Identified',
      body.estimated_value_usd !== undefined && body.estimated_value_usd !== '' ? Number(body.estimated_value_usd) : null,
      req.user!.id,
      body.qualification_notes ? String(body.qualification_notes) : null
    );
    db.prepare(
      `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
       VALUES (?, 'opportunity', ?, 'Sales opportunity qualification requires human approval', 1, 'Pending')`
    ).run(crypto.randomUUID(), id, id);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_OPPORTUNITY',
      schemaName: 'intelligence',
      tableName: 'opportunities',
      recordId: id,
    });
    res.status(201).json(db.prepare('SELECT * FROM opportunities WHERE id = ?').get(id));
  });

  // AI Research Jobs (Orchestrator via Gemini Interactions API -> Candidates Only)
  app.get('/api/v1/research/jobs', requireAuth(READ_ROLES), (_req, res) => {
    res.json(db.prepare('SELECT * FROM research_jobs ORDER BY created_at DESC').all());
  });

  app.post('/api/v1/research/jobs', requireAuth(RESEARCH_WRITE_ROLES), async (req: AuthedRequest, res) => {
    const body = req.body as { job_type?: string; target_query?: string; market_category_id?: string };
    if (!body.job_type || !body.target_query || body.target_query.trim().length < 3) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'job_type and target_query (min 3 chars) are required.' } });
      return;
    }

    const jobId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO research_jobs (id, job_type, target_query, market_category_id, status, requested_by, started_at)
       VALUES (?, ?, ?, ?, 'Running', ?, datetime('now'))`
    ).run(jobId, body.job_type, body.target_query.trim(), body.market_category_id || null, req.user!.id);

    try {
      const candidate = await runResearchOrchestratorWithGemini(body.target_query.trim(), body.job_type);

      const compId = crypto.randomUUID();
      const companyCode = allocateNextCompanyCode(db);
      db.prepare(
        `INSERT INTO companies (
          id, company_code, legal_name, common_name, slug, normalized_name, corporate_group_name,
          ownership_type, headquarters_province, overview_summary, operating_status,
          verification_status, is_public_approved, research_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', 'To Verify', 0, ?)`
      ).run(
        compId,
        companyCode,
        candidate.company.legal_name,
        candidate.company.common_name,
        `${makeSlug(candidate.company.common_name)}-${companyCode.toLowerCase()}`,
        normalizeCompanyName(candidate.company.legal_name),
        candidate.company.corporate_group_name || null,
        candidate.company.ownership_type,
        candidate.company.headquarters_province || null,
        candidate.company.overview_summary,
        new Date().toISOString().slice(0, 10)
      );

      const catRow = db
        .prepare('SELECT id FROM market_categories WHERE code = ?')
        .get(candidate.company.market_category_code) as { id: string } | undefined;
      if (catRow) {
        db.prepare(
          `INSERT INTO company_market_links (id, company_id, market_category_id, is_primary, verification_status)
           VALUES (?, ?, ?, 1, 'To Verify')`
        ).run(crypto.randomUUID(), compId, catRow.id);
      }

      const facId = crypto.randomUUID();
      const plantCode = allocateNextPlantCode(db);
      db.prepare(
        `INSERT INTO facilities (
          id, plant_code, company_id, facility_type_id, name, slug, province, capacity_summary,
          operating_status, overview_summary, verification_status, is_public_approved, research_date
        ) VALUES (?, ?, ?, 'ft-process', ?, ?, ?, ?, ?, ?, 'To Verify', 0, ?)`
      ).run(
        facId,
        plantCode,
        compId,
        candidate.facility.name,
        `${makeSlug(candidate.facility.name)}-${plantCode.toLowerCase()}`,
        candidate.facility.province,
        candidate.facility.capacity_summary || null,
        candidate.facility.operating_status,
        candidate.facility.overview_summary,
        new Date().toISOString().slice(0, 10)
      );

      const srcId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO sources (id, source_url, publisher, title, source_type, created_by)
         VALUES (?, ?, ?, ?, 'Industry Media', ?)`
      ).run(
        srcId,
        candidate.source_citation.source_url,
        candidate.source_citation.publisher,
        candidate.source_citation.title,
        req.user!.id
      );

      const evId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO evidence_items (id, source_id, document_location, excerpt_text) VALUES (?, ?, ?, ?)`
      ).run(evId, srcId, candidate.source_citation.document_location, candidate.source_citation.excerpt_text);

      const claimId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO claims (id, entity_type, entity_id, claim_field, claim_value, evidence_item_id, verification_status, is_ai_candidate, confidence_score)
         VALUES (?, 'facility', ?, ?, ?, ?, 'To Verify', 1, 0.72)`
      ).run(
        claimId,
        facId,
        candidate.capex_or_opex_signal.kind,
        `${candidate.capex_or_opex_signal.title}: ${candidate.capex_or_opex_signal.technical_scope}`,
        evId
      );

      db.prepare(
        `INSERT INTO review_queue (id, entity_type, entity_id, claim_id, review_reason, priority, status)
         VALUES (?, 'company', ?, NULL, 'AI research candidate company requires human verification', 2, 'Pending')`
      ).run(crypto.randomUUID(), compId);

      db.prepare(
        `INSERT INTO review_queue (id, entity_type, entity_id, claim_id, review_reason, priority, status)
         VALUES (?, 'facility', ?, ?, 'AI-extracted technical signal requires human verification', 1, 'Pending')`
      ).run(crypto.randomUUID(), facId, claimId);

      db.prepare(
        `INSERT INTO agent_runs (id, research_job_id, agent_name, status, model_provider, model_name, output_summary)
         VALUES (?, ?, 'orchestrator', 'Succeeded', 'gemini', 'gemini-4-hydrogen', ?)`
      ).run(crypto.randomUUID(), jobId, JSON.stringify({ company_id: compId, facility_id: facId, notes: candidate.agent_notes }));

      db.prepare(
        `UPDATE research_jobs SET status = 'Awaiting Review', company_id = ?, agent_summary = ?, completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(compId, candidate.agent_notes, jobId);

      writeAuditLog({
        actorUserId: req.user!.id,
        action: 'RUN_AI_RESEARCH_JOB',
        schemaName: 'workflow',
        tableName: 'research_jobs',
        recordId: jobId,
        newValues: { company_id: compId, facility_id: facId },
      });

      res.status(201).json(db.prepare('SELECT * FROM research_jobs WHERE id = ?').get(jobId));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Research job execution failed.';
      db.prepare(
        `UPDATE research_jobs SET status = 'Failed', error_message = ?, completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(msg, jobId);
      res.status(502).json({ error: { code: 'AI_EXECUTION_ERROR', message: msg } });
    }
  });

  // Human Verification Review Queue
  app.get('/api/v1/review/queue', requireAuth(REVIEW_ROLES), (req, res) => {
    const statusFilter = typeof req.query.status_filter === 'string' ? req.query.status_filter : '';
    const rows = statusFilter
      ? db
          .prepare(
            `SELECT rq.*, cl.claim_field, cl.claim_value, cl.is_ai_candidate
             FROM review_queue rq
             LEFT JOIN claims cl ON cl.id = rq.claim_id
             WHERE rq.status = ?
             ORDER BY rq.priority ASC, rq.created_at DESC`
          )
          .all(statusFilter)
      : db
          .prepare(
            `SELECT rq.*, cl.claim_field, cl.claim_value, cl.is_ai_candidate
             FROM review_queue rq
             LEFT JOIN claims cl ON cl.id = rq.claim_id
             ORDER BY CASE WHEN rq.status = 'Pending' THEN 0 ELSE 1 END, rq.priority ASC, rq.created_at DESC`
          )
          .all();
    res.json(rows);
  });

  app.post('/api/v1/review/queue/:id/decide', requireAuth(REVIEW_ROLES), (req: AuthedRequest, res) => {
    const item = db.prepare('SELECT * FROM review_queue WHERE id = ?').get(req.params.id) as
      | { id: string; entity_type: string; entity_id: string; claim_id: string | null }
      | undefined;
    if (!item) {
      res.status(404).json({ error: { code: 'HTTP_404', message: 'Review queue item not found.' } });
      return;
    }

    const { decision, decision_notes, approve_public } = req.body as {
      decision?: 'Approved' | 'Rejected' | 'Flagged Conflicting' | 'Mark Outdated';
      decision_notes?: string;
      approve_public?: boolean;
    };

    if (!decision || !decision_notes || decision_notes.trim().length < 3) {
      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'decision and decision_notes are required.' } });
      return;
    }

    const decisionToVerif: Record<string, string> = {
      Approved: 'Verified',
      Rejected: 'To Verify',
      'Flagged Conflicting': 'Conflicting',
      'Mark Outdated': 'Outdated',
    };
    const decisionToQueueStatus: Record<string, string> = {
      Approved: 'Approved',
      Rejected: 'Rejected',
      'Flagged Conflicting': 'Flagged Conflicting',
      'Mark Outdated': 'Approved',
    };

    const newVerif = decisionToVerif[decision];
    const newQueueStatus = decisionToQueueStatus[decision];
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE review_queue SET status = ?, decided_by = ?, decision_notes = ?, decided_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(newQueueStatus, req.user!.id, decision_notes.trim(), now, item.id);

    if (item.claim_id) {
      db.prepare(
        `UPDATE claims SET verification_status = ?, reviewed_by = ?, reviewed_at = ?, review_notes = ? WHERE id = ?`
      ).run(newVerif, req.user!.id, now, decision_notes.trim(), item.claim_id);
    } else {
      const publicFlag = decision === 'Approved' && approve_public ? 1 : 0;
      if (item.entity_type === 'company') {
        db.prepare(
          `UPDATE companies SET verification_status = ?, is_public_approved = ?, verified_by = ?, verified_at = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(newVerif, publicFlag, req.user!.id, now, item.entity_id);
        db.prepare(
          `UPDATE epc_profiles SET verification_status = ?, last_updated = date('now') WHERE company_id = ?`
        ).run(newVerif, item.entity_id);
      } else if (item.entity_type === 'epc_project') {
        db.prepare(
          `UPDATE epc_project_references SET verification_status = ? WHERE id = ?`
        ).run(newVerif, item.entity_id);
      } else if (item.entity_type === 'facility') {
        db.prepare(
          `UPDATE facilities SET verification_status = ?, is_public_approved = ?, verified_by = ?, verified_at = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(newVerif, publicFlag, req.user!.id, now, item.entity_id);
      } else if (item.entity_type === 'capex_project') {
        db.prepare(
          `UPDATE capex_projects SET verification_status = ?, is_public_approved = ?, verified_by = ?, verified_at = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(newVerif, publicFlag, req.user!.id, now, item.entity_id);
      } else if (item.entity_type === 'opex_need') {
        db.prepare(
          `UPDATE opex_needs SET verification_status = ?, verified_by = ?, verified_at = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(newVerif, req.user!.id, now, item.entity_id);
      } else if (item.entity_type === 'opportunity') {
        db.prepare(
          `UPDATE opportunities SET verification_status = ?, approved_by = ?, approved_at = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(newVerif, decision === 'Approved' ? req.user!.id : null, decision === 'Approved' ? now : null, item.entity_id);
      }
    }

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'REVIEW_DECISION',
      schemaName: 'workflow',
      tableName: 'review_queue',
      recordId: item.id,
      newValues: { decision, verification_status: newVerif, approve_public: Boolean(approve_public) },
      reason: decision_notes.trim(),
    });

    res.json(db.prepare('SELECT * FROM review_queue WHERE id = ?').get(item.id));
  });

  // Audit Logs
  app.get('/api/v1/workspace/audit-logs', requireAuth(READ_ROLES), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT al.*, u.email AS actor_email, u.full_name AS actor_name
           FROM audit_logs al
           LEFT JOIN app_users u ON u.id = al.actor_user_id
           ORDER BY al.created_at DESC
           LIMIT 100`
        )
        .all()
    );
  });

  // Administration: User listing (admin role only, never returns password_hash)
  app.get('/api/v1/admin/users', requireAuth(['admin']), (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT id, email, full_name, role, is_active, created_at, updated_at
           FROM app_users
           ORDER BY created_at ASC`
        )
        .all()
    );
  });

  // Tenant-Private CRM routes (Stage 5)
  registerCrmRoutes(app, writeAuditLog);

  // One Global AI Business Assistant routes (Stage 7)
  registerAssistantRoutes(app, writeAuditLog);

  // Geospatial Map Features (GeoJSON FeatureCollection from real SQLite records)
  app.get('/api/v1/workspace/map-features', requireAuth(READ_ROLES), (_req, res) => {
    // Deterministic city-center reference coordinates strictly for companies without facility coordinates
    const CITY_CENTROIDS: Record<string, [number, number]> = {
      'south jakarta': [106.8106, -6.2615],
      'east jakarta': [106.8892, -6.225],
      'central jakarta': [106.8272, -6.1751],
      'north jakarta': [106.8712, -6.1384],
      'west jakarta': [106.7588, -6.1683],
      jakarta: [106.8456, -6.2088],
      'south tangerang': [106.7113, -6.2886],
      cilegon: [106.0513, -6.0023],
      bontang: [117.4882, 0.1324],
      batam: [104.0305, 1.0456],
      bekasi: [106.9924, -6.2349],
    };

    const facilityRows = db
      .prepare(
        `SELECT
           f.id AS feature_id,
           f.plant_code,
           f.name AS location_name,
           f.company_id,
           c.company_code,
           c.common_name AS company_name,
           c.legal_name,
           c.corporate_group_name,
           c.ownership_type,
           c.main_commodities,
           c.operating_status AS company_status,
           ft.name AS facility_type_name,
           f.province,
           f.regency_or_city AS city,
           f.industrial_estate,
           f.capacity_summary,
           f.operating_status,
           f.overview_summary,
           f.verification_status,
           f.is_public_approved,
           f.latitude,
           f.longitude,
           f.updated_at,
           mc.id AS market_category_id,
           mc.code AS market_code,
           mc.name AS market_name,
           ep.id AS epc_profile_id,
           ep.contractor_tier,
           ca.relationship_status AS crm_status,
           (SELECT COUNT(*) FROM capex_projects cp WHERE cp.facility_id = f.id AND cp.archived_at IS NULL) AS capex_count,
           (SELECT COUNT(*) FROM opex_needs op WHERE op.facility_id = f.id AND op.archived_at IS NULL) AS opex_count,
           (SELECT COUNT(*) FROM opportunities opp WHERE opp.company_id = f.company_id AND opp.archived_at IS NULL) AS opportunity_count,
           (SELECT COUNT(*) FROM entity_source_links esl WHERE esl.entity_id = f.company_id AND esl.entity_type = 'company') AS source_count
         FROM facilities f
         JOIN companies c ON c.id = f.company_id AND c.archived_at IS NULL
         JOIN facility_types ft ON ft.id = f.facility_type_id
         LEFT JOIN company_market_links cml ON cml.company_id = c.id AND cml.is_primary = 1
         LEFT JOIN market_categories mc ON mc.id = cml.market_category_id
         LEFT JOIN epc_profiles ep ON ep.company_id = c.id
         LEFT JOIN crm_accounts ca ON ca.company_id = c.id
         WHERE f.archived_at IS NULL AND f.latitude IS NOT NULL AND f.longitude IS NOT NULL`
      )
      .all() as Array<Record<string, unknown>>;

    const hqRows = db
      .prepare(
        `SELECT
           c.id AS company_id,
           c.company_code,
           c.common_name AS company_name,
           c.legal_name,
           c.corporate_group_name,
           c.ownership_type,
           c.main_commodities,
           c.headquarters_province AS province,
           c.headquarters_city AS city,
           c.operating_status,
           c.overview_summary,
           c.verification_status,
           c.is_public_approved,
           c.updated_at,
           mc.id AS market_category_id,
           mc.code AS market_code,
           mc.name AS market_name,
           ep.id AS epc_profile_id,
           ep.contractor_tier,
           ep.indonesia_office_presence,
           ca.relationship_status AS crm_status,
           (SELECT COUNT(*) FROM capex_projects cp WHERE cp.company_id = c.id AND cp.archived_at IS NULL) AS capex_count,
           (SELECT COUNT(*) FROM opex_needs op WHERE op.company_id = c.id AND op.archived_at IS NULL) AS opex_count,
           (SELECT COUNT(*) FROM opportunities opp WHERE opp.company_id = c.id AND opp.archived_at IS NULL) AS opportunity_count,
           (SELECT COUNT(*) FROM entity_source_links esl WHERE esl.entity_id = c.id AND esl.entity_type = 'company') AS source_count
         FROM companies c
         LEFT JOIN company_market_links cml ON cml.company_id = c.id AND cml.is_primary = 1
         LEFT JOIN market_categories mc ON mc.id = cml.market_category_id
         LEFT JOIN epc_profiles ep ON ep.company_id = c.id
         LEFT JOIN crm_accounts ca ON ca.company_id = c.id
         WHERE c.archived_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM facilities f
             WHERE f.company_id = c.id AND f.archived_at IS NULL AND f.latitude IS NOT NULL AND f.longitude IS NOT NULL
           )`
      )
      .all() as Array<Record<string, unknown>>;

    const features: Array<{
      type: 'Feature';
      geometry: { type: 'Point'; coordinates: [number, number] };
      properties: Record<string, unknown>;
    }> = [];

    for (const row of facilityRows) {
      const lng = Number(row.longitude);
      const lat = Number(row.latitude);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lng, lat] },
        properties: {
          feature_id: row.feature_id,
          company_id: row.company_id,
          company_code: row.company_code || '',
          company_name: row.company_name,
          legal_name: row.legal_name,
          location_name: row.location_name,
          location_type: 'Facility',
          coord_precision: 'Site coordinates',
          facility_type_name: row.facility_type_name,
          province: row.province || '',
          city: row.city || '',
          industrial_estate: row.industrial_estate || '',
          market_category_id: row.market_category_id || '',
          market_code: row.market_code || '',
          market_name: row.market_name || 'Unclassified',
          capacity_summary: row.capacity_summary || '',
          operating_status: row.operating_status || 'Unknown',
          overview_summary: row.overview_summary || '',
          verification_status: row.verification_status || 'To Verify',
          is_public_approved: Boolean(row.is_public_approved),
          is_epc: Boolean(row.epc_profile_id),
          epc_tier: row.contractor_tier || '',
          crm_status: row.crm_status || '',
          capex_count: Number(row.capex_count || 0),
          opex_count: Number(row.opex_count || 0),
          opportunity_count: Number(row.opportunity_count || 0),
          source_count: Number(row.source_count || 0),
          updated_at: row.updated_at || '',
        },
      });
    }

    // Small deterministic jitter strictly for overlapping city-level HQ reference pins so individual offices remain clickable when zoomed in
    const cityCounts = new Map<string, number>();
    for (const row of hqRows) {
      const cityKey = String(row.city || '').trim().toLowerCase();
      const base = CITY_CENTROIDS[cityKey];
      if (!base) continue;
      const idx = cityCounts.get(cityKey) || 0;
      cityCounts.set(cityKey, idx + 1);
      const angle = (idx * 137.5 * Math.PI) / 180;
      const radius = idx === 0 ? 0 : 0.008 + Math.floor(idx / 6) * 0.006;
      const lng = base[0] + Math.cos(angle) * radius;
      const lat = base[1] + Math.sin(angle) * radius;
      const isEpc = Boolean(row.epc_profile_id);
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lng, lat] },
        properties: {
          feature_id: `hq-${row.company_id}`,
          company_id: row.company_id,
          company_code: row.company_code || '',
          company_name: row.company_name,
          legal_name: row.legal_name,
          location_name: isEpc
            ? `${row.city} Office (EPC)`
            : `${row.city} Headquarters`,
          location_type: isEpc ? 'EPC Office' : 'Headquarters',
          coord_precision: 'City-level reference (approximate)',
          facility_type_name: isEpc ? 'Engineering / EPC Office' : 'Corporate Headquarters',
          province: row.province || '',
          city: row.city || '',
          industrial_estate: '',
          market_category_id: row.market_category_id || '',
          market_code: row.market_code || '',
          market_name: row.market_name || (isEpc ? 'EPC & Engineering' : 'Unclassified'),
          capacity_summary: row.indonesia_office_presence || '',
          operating_status: row.operating_status || 'Active',
          overview_summary: row.overview_summary || '',
          verification_status: row.verification_status || 'To Verify',
          is_public_approved: Boolean(row.is_public_approved),
          is_epc: isEpc,
          epc_tier: row.contractor_tier || '',
          crm_status: row.crm_status || '',
          capex_count: Number(row.capex_count || 0),
          opex_count: Number(row.opex_count || 0),
          opportunity_count: Number(row.opportunity_count || 0),
          source_count: Number(row.source_count || 0),
          updated_at: row.updated_at || '',
        },
      });
    }

    res.json({
      type: 'FeatureCollection',
      features,
      meta: {
        facility_count: facilityRows.length,
        hq_count: features.length - facilityRows.length,
      },
    });
  });

  // =========================================================================
  // EPC CONTRACTORS & ENGINEERING COMPANIES INTELLIGENCE MODULE
  // =========================================================================
  const EPC_BD_WRITE_ROLES: UserRole[] = ['admin', 'lead_researcher', 'sales_manager', 'researcher'];

  app.get('/api/v1/epc/taxonomy', requireAuth(READ_ROLES), (_req, res) => {
    const categories = db
      .prepare('SELECT * FROM epc_contractor_categories ORDER BY display_order ASC')
      .all();
    const capabilities = db
      .prepare('SELECT * FROM epc_capability_definitions ORDER BY display_order ASC')
      .all();
    res.json({ categories, capabilities });
  });

  app.get('/api/v1/epc/dashboard', requireAuth(READ_ROLES), (_req, res) => {
    const totalContractors = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM epc_profiles ep
           JOIN companies c ON c.id = ep.company_id
           WHERE c.archived_at IS NULL`
        )
        .get() as { cnt: number }
    ).cnt;

    const tierRows = db
      .prepare(
        `SELECT ep.contractor_tier, COUNT(*) AS cnt
         FROM epc_profiles ep
         JOIN companies c ON c.id = ep.company_id
         WHERE c.archived_at IS NULL
         GROUP BY ep.contractor_tier`
      )
      .all() as Array<{ contractor_tier: string; cnt: number }>;
    const tierDistribution: Record<string, number> = { 'Tier A': 0, 'Tier B': 0, 'Tier C': 0 };
    for (const r of tierRows) tierDistribution[r.contractor_tier] = r.cnt;

    const verifRows = db
      .prepare(
        `SELECT ep.verification_status, COUNT(*) AS cnt
         FROM epc_profiles ep
         JOIN companies c ON c.id = ep.company_id
         WHERE c.archived_at IS NULL
         GROUP BY ep.verification_status`
      )
      .all() as Array<{ verification_status: string; cnt: number }>;
    const verificationBreakdown: Record<string, number> = {};
    for (const r of verifRows) verificationBreakdown[r.verification_status] = r.cnt;

    const byCategory = db
      .prepare(
        `SELECT ec.id, ec.code, ec.name, ec.market_category_id,
                COUNT(DISTINCT CASE WHEN c.archived_at IS NULL THEN ecc.company_id END) AS contractor_count,
                COUNT(DISTINCT pr.id) AS project_count
         FROM epc_contractor_categories ec
         LEFT JOIN epc_company_categories ecc ON ecc.epc_category_id = ec.id
         LEFT JOIN companies c ON c.id = ecc.company_id
         LEFT JOIN epc_project_references pr ON pr.epc_category_id = ec.id
         GROUP BY ec.id, ec.code, ec.name, ec.market_category_id
         ORDER BY ec.display_order ASC`
      )
      .all();

    const byCountry = db
      .prepare(
        `SELECT COALESCE(c.country_of_origin, 'Indonesia') AS country_of_origin, COUNT(*) AS contractor_count
         FROM epc_profiles ep
         JOIN companies c ON c.id = ep.company_id
         WHERE c.archived_at IS NULL
         GROUP BY COALESCE(c.country_of_origin, 'Indonesia')
         ORDER BY contractor_count DESC, country_of_origin ASC`
      )
      .all();

    const byCapability = db
      .prepare(
        `SELECT cd.id, cd.code, cd.name, cd.phase_group,
                COUNT(DISTINCT CASE WHEN c.archived_at IS NULL THEN ecc.company_id END) AS contractor_count
         FROM epc_capability_definitions cd
         LEFT JOIN epc_company_capabilities ecc ON ecc.capability_id = cd.id
         LEFT JOIN companies c ON c.id = ecc.company_id
         GROUP BY cd.id, cd.code, cd.name, cd.phase_group
         ORDER BY cd.display_order ASC`
      )
      .all();

    const totalProjects = (
      db.prepare('SELECT COUNT(*) AS cnt FROM epc_project_references').get() as { cnt: number }
    ).cnt;
    const activeProjects = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM epc_project_references
           WHERE project_status IN ('Active', 'Awarded', 'Under Construction', 'Planned')`
        )
        .get() as { cnt: number }
    ).cnt;
    const completedProjects = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM epc_project_references
           WHERE project_status IN ('Completed', 'Historical')`
        )
        .get() as { cnt: number }
    ).cnt;

    const byContractType = db
      .prepare(
        `SELECT contract_type, COUNT(*) AS count
         FROM epc_project_references
         GROUP BY contract_type
         ORDER BY count DESC`
      )
      .all();

    const topContractors = db
      .prepare(
        `SELECT c.id AS company_id, c.company_code, c.common_name, ep.contractor_tier,
                COUNT(pr.id) AS project_count
         FROM epc_profiles ep
         JOIN companies c ON c.id = ep.company_id
         LEFT JOIN epc_project_references pr ON pr.contractor_company_id = c.id
         WHERE c.archived_at IS NULL
         GROUP BY c.id, c.company_code, c.common_name, ep.contractor_tier
         ORDER BY project_count DESC, CASE ep.contractor_tier WHEN 'Tier A' THEN 1 WHEN 'Tier B' THEN 2 ELSE 3 END
         LIMIT 10`
      )
      .all();

    const totalBdOpps = (
      db.prepare('SELECT COUNT(*) AS cnt FROM epc_bd_opportunities').get() as { cnt: number }
    ).cnt;
    const contractorsWithBd = (
      db.prepare('SELECT COUNT(DISTINCT contractor_company_id) AS cnt FROM epc_bd_opportunities').get() as {
        cnt: number;
      }
    ).cnt;
    const bdByStage = db
      .prepare(
        `SELECT opportunity_stage AS stage, COUNT(*) AS count
         FROM epc_bd_opportunities
         GROUP BY opportunity_stage
         ORDER BY count DESC`
      )
      .all();

    const priorityTierAPipeline = db
      .prepare(
        `SELECT c.id AS company_id, c.company_code, c.common_name, c.legal_name,
                c.country_of_origin, ep.contractor_role, ep.verification_status,
                COUNT(DISTINCT pr.id) AS project_count,
                COUNT(DISTINCT bd.id) AS bd_opp_count
         FROM epc_profiles ep
         JOIN companies c ON c.id = ep.company_id
         LEFT JOIN epc_project_references pr ON pr.contractor_company_id = c.id
         LEFT JOIN epc_bd_opportunities bd ON bd.contractor_company_id = c.id
         WHERE c.archived_at IS NULL AND ep.contractor_tier = 'Tier A'
         GROUP BY c.id, c.company_code, c.common_name, c.legal_name, c.country_of_origin, ep.contractor_role, ep.verification_status
         ORDER BY bd_opp_count DESC, project_count DESC, c.common_name ASC`
      )
      .all();

    res.json({
      total_contractors: totalContractors,
      tier_distribution: tierDistribution,
      verification_breakdown: verificationBreakdown,
      by_category: byCategory,
      by_country: byCountry,
      by_capability: byCapability,
      project_stats: {
        total: totalProjects,
        active_count: activeProjects,
        completed_count: completedProjects,
        by_contract_type: byContractType,
        top_contractors: topContractors,
      },
      bd_stats: {
        total_opportunities: totalBdOpps,
        contractors_with_bd_opps: contractorsWithBd,
        by_stage: bdByStage,
      },
      priority_tier_a_pipeline: priorityTierAPipeline,
    });
  });

  app.get('/api/v1/epc/contractors', requireAuth(READ_ROLES), (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const tier = typeof req.query.contractor_tier === 'string' ? req.query.contractor_tier.trim() : '';
    const epcCatId = typeof req.query.epc_category_id === 'string' ? req.query.epc_category_id.trim() : '';
    const marketCatId = typeof req.query.market_category_id === 'string' ? req.query.market_category_id.trim() : '';
    const capabilityId = typeof req.query.capability_id === 'string' ? req.query.capability_id.trim() : '';
    const country = typeof req.query.country_of_origin === 'string' ? req.query.country_of_origin.trim() : '';
    const role = typeof req.query.contractor_role === 'string' ? req.query.contractor_role.trim() : '';
    const verif = typeof req.query.verification_status === 'string' ? req.query.verification_status.trim() : '';

    let sql = `
      SELECT DISTINCT
        c.id, c.company_code, c.legal_name, c.common_name, c.corporate_group_name,
        c.parent_company_id, c.ownership_type, c.country_of_origin,
        c.headquarters_province, c.headquarters_city, c.website_url, c.overview_summary,
        ep.id AS epc_profile_id, ep.contractor_role, ep.contractor_tier, ep.tier_rationale,
        ep.tier_assessment_date, ep.indonesian_legal_entity, ep.indonesia_office_presence,
        ep.epc_capabilities_summary, ep.engineering_capabilities, ep.construction_capabilities,
        ep.procurement_capabilities, ep.commissioning_capabilities, ep.maintenance_capabilities,
        ep.international_references, ep.main_clients, ep.bd_contacts,
        ep.verification_status, ep.analyst_notes, ep.last_updated
      FROM epc_profiles ep
      JOIN companies c ON c.id = ep.company_id
      LEFT JOIN epc_company_categories ecc ON ecc.company_id = c.id
      LEFT JOIN epc_company_capabilities ecap ON ecap.company_id = c.id
      LEFT JOIN company_market_links cml ON cml.company_id = c.id
      WHERE c.archived_at IS NULL
    `;
    const params: string[] = [];

    if (search) {
      sql += ` AND (c.common_name LIKE ? OR c.legal_name LIKE ? OR c.company_code LIKE ? OR ep.main_clients LIKE ? OR ep.epc_capabilities_summary LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (tier) {
      sql += ` AND ep.contractor_tier = ?`;
      params.push(tier);
    }
    if (epcCatId) {
      sql += ` AND ecc.epc_category_id = ?`;
      params.push(epcCatId);
    }
    if (marketCatId) {
      sql += ` AND cml.market_category_id = ?`;
      params.push(marketCatId);
    }
    if (capabilityId) {
      sql += ` AND ecap.capability_id = ?`;
      params.push(capabilityId);
    }
    if (country) {
      sql += ` AND c.country_of_origin LIKE ?`;
      params.push(`%${country}%`);
    }
    if (role) {
      sql += ` AND ep.contractor_role = ?`;
      params.push(role);
    }
    if (verif) {
      sql += ` AND ep.verification_status = ?`;
      params.push(verif);
    }

    sql += ` ORDER BY CASE ep.contractor_tier WHEN 'Tier A' THEN 1 WHEN 'Tier B' THEN 2 ELSE 3 END, c.common_name ASC`;
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

    const catLinks = db
      .prepare(
        `SELECT ecc.company_id, ecc.epc_category_id, ecc.is_primary, ecc.specialties,
                ec.code AS category_code, ec.name AS category_name, ec.market_category_id
         FROM epc_company_categories ecc
         JOIN epc_contractor_categories ec ON ec.id = ecc.epc_category_id
         ORDER BY ecc.is_primary DESC, ec.display_order ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const capLinks = db
      .prepare(
        `SELECT ecap.company_id, ecap.capability_id, cd.code AS capability_code, cd.name AS capability_name, cd.phase_group
         FROM epc_company_capabilities ecap
         JOIN epc_capability_definitions cd ON cd.id = ecap.capability_id
         ORDER BY cd.display_order ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const prjCounts = db
      .prepare('SELECT contractor_company_id, COUNT(*) AS cnt FROM epc_project_references GROUP BY contractor_company_id')
      .all() as Array<{ contractor_company_id: string; cnt: number }>;
    const prjCountMap = new Map(prjCounts.map((r) => [r.contractor_company_id, r.cnt]));

    const bdCounts = db
      .prepare('SELECT contractor_company_id, COUNT(*) AS cnt FROM epc_bd_opportunities GROUP BY contractor_company_id')
      .all() as Array<{ contractor_company_id: string; cnt: number }>;
    const bdCountMap = new Map(bdCounts.map((r) => [r.contractor_company_id, r.cnt]));

    const enriched = rows.map((row) => {
      const cid = String(row.id);
      return {
        ...row,
        epc_categories: catLinks.filter((l) => l.company_id === cid),
        capabilities: capLinks.filter((l) => l.company_id === cid),
        project_count: prjCountMap.get(cid) || 0,
        bd_opp_count: bdCountMap.get(cid) || 0,
      };
    });

    res.json(enriched);
  });

  app.get('/api/v1/epc/contractors/:companyId', requireAuth(READ_ROLES), (req, res) => {
    const row = db
      .prepare(
        `SELECT c.*,
                ep.id AS epc_profile_id, ep.contractor_role, ep.contractor_tier, ep.tier_rationale,
                ep.tier_assessment_date, ep.indonesian_legal_entity, ep.indonesia_office_presence,
                ep.epc_capabilities_summary, ep.engineering_capabilities, ep.construction_capabilities,
                ep.procurement_capabilities, ep.commissioning_capabilities, ep.maintenance_capabilities,
                ep.international_references, ep.main_clients, ep.bd_contacts,
                ep.verification_status AS epc_verification_status, ep.analyst_notes AS epc_analyst_notes,
                ep.last_updated AS epc_last_updated
         FROM epc_profiles ep
         JOIN companies c ON c.id = ep.company_id
         WHERE c.id = ? AND c.archived_at IS NULL`
      )
      .get(req.params.companyId) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: { code: 'HTTP_404', message: 'EPC contractor profile not found.' } });
      return;
    }

    const epcCategories = db
      .prepare(
        `SELECT ecc.*, ec.code AS category_code, ec.name AS category_name, ec.market_category_id
         FROM epc_company_categories ecc
         JOIN epc_contractor_categories ec ON ec.id = ecc.epc_category_id
         WHERE ecc.company_id = ?
         ORDER BY ecc.is_primary DESC, ec.display_order ASC`
      )
      .all(req.params.companyId);

    const capabilityMatrix = db
      .prepare(
        `SELECT cd.id, cd.code, cd.name, cd.phase_group, cd.display_order,
                CASE WHEN ecc.id IS NOT NULL THEN 1 ELSE 0 END AS is_documented,
                ecc.evidence_notes, ecc.verification_status
         FROM epc_capability_definitions cd
         LEFT JOIN epc_company_capabilities ecc ON ecc.capability_id = cd.id AND ecc.company_id = ?
         ORDER BY cd.display_order ASC`
      )
      .all(req.params.companyId);

    const projects = db
      .prepare(
        `SELECT pr.*, mc.code AS market_code, mc.name AS market_name,
                ec.code AS epc_category_code, ec.name AS epc_category_name,
                oc.company_code AS owner_company_code, oc.common_name AS owner_company_name
         FROM epc_project_references pr
         JOIN market_categories mc ON mc.id = pr.market_category_id
         LEFT JOIN epc_contractor_categories ec ON ec.id = pr.epc_category_id
         LEFT JOIN companies oc ON oc.id = pr.owner_company_id
         WHERE pr.contractor_company_id = ?
         ORDER BY pr.project_code ASC`
      )
      .all(req.params.companyId);

    const bdOpportunities = db
      .prepare(
        `SELECT bd.*, pr.project_code, pr.project_name, oc.common_name AS owner_company_name
         FROM epc_bd_opportunities bd
         LEFT JOIN epc_project_references pr ON pr.id = bd.project_reference_id
         LEFT JOIN companies oc ON oc.id = bd.owner_company_id
         WHERE bd.contractor_company_id = ?
         ORDER BY bd.updated_at DESC`
      )
      .all(req.params.companyId);

    const parentRelationships = db
      .prepare(
        `SELECT cr.*, p.company_code AS related_company_code, p.common_name AS related_company_name, p.legal_name AS related_legal_name
         FROM corporate_relationships cr
         JOIN companies p ON p.id = cr.parent_company_id
         WHERE cr.child_company_id = ?`
      )
      .all(req.params.companyId);

    const sources = db
      .prepare(
        `SELECT s.*
         FROM entity_source_links esl
         JOIN sources s ON s.id = esl.source_id
         WHERE esl.entity_type = 'company' AND esl.entity_id = ?`
      )
      .all(req.params.companyId);

    res.json({
      ...row,
      epc_categories: epcCategories,
      capability_matrix: capabilityMatrix,
      projects,
      bd_opportunities: bdOpportunities,
      parent_relationships: parentRelationships,
      sources,
    });
  });

  app.post('/api/v1/epc/contractors', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const existingCompanyId = typeof body.company_id === 'string' ? body.company_id.trim() : '';
    const contractorTier = typeof body.contractor_tier === 'string' ? body.contractor_tier.trim() : '';
    const tierRationale = typeof body.tier_rationale === 'string' ? body.tier_rationale.trim() : '';
    const contractorRole = typeof body.contractor_role === 'string' ? body.contractor_role.trim() : 'EPC Contractor';
    const indonesiaLegal = typeof body.indonesian_legal_entity === 'string' ? body.indonesian_legal_entity.trim() : '';
    const officePresence = typeof body.indonesia_office_presence === 'string' ? body.indonesia_office_presence.trim() : '';

    if (!contractorTier || !tierRationale || !officePresence) {
      res.status(422).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'contractor_tier, tier_rationale, and indonesia_office_presence are required.',
        },
      });
      return;
    }

    let targetCompanyId = existingCompanyId;
    const researchDate = new Date().toISOString().slice(0, 10);

    if (targetCompanyId) {
      const compExists = db
        .prepare('SELECT id, legal_name, common_name FROM companies WHERE id = ? AND archived_at IS NULL')
        .get(targetCompanyId) as { id: string; legal_name: string; common_name: string } | undefined;
      if (!compExists) {
        res.status(404).json({ error: { code: 'HTTP_404', message: 'Selected master company record not found.' } });
        return;
      }
      const alreadyEpc = db
        .prepare('SELECT id FROM epc_profiles WHERE company_id = ?')
        .get(targetCompanyId);
      if (alreadyEpc) {
        res.status(409).json({
          error: {
            code: 'DUPLICATE_EPC_PROFILE',
            message: `${compExists.common_name} already has an EPC contractor profile in this database.`,
          },
        });
        return;
      }
    } else {
      const legalName = typeof body.legal_name === 'string' ? body.legal_name.trim() : '';
      const commonName = typeof body.common_name === 'string' ? body.common_name.trim() : '';
      if (!legalName || !commonName) {
        res.status(422).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Either select an existing company_id or provide legal_name and common_name.',
          },
        });
        return;
      }
      const duplicates = findCompanyDuplicates(legalName, commonName);
      if (duplicates.length > 0) {
        res.status(409).json({
          error: {
            code: 'DUPLICATE_COMPANY',
            message: `Company already exists in Company Master: ${duplicates[0].common_name} (${duplicates[0].company_code || duplicates[0].id}). Select it under "Link Existing Master Company" instead of creating a duplicate.`,
            matches: duplicates,
          },
        });
        return;
      }

      targetCompanyId = crypto.randomUUID();
      const companyCode = allocateNextCompanyCode(db);
      db.prepare(
        `INSERT INTO companies (
          id, company_code, legal_name, common_name, slug, normalized_name,
          corporate_group_name, entity_role, ownership_type, country_of_origin,
          business_classification, business_activities, headquarters_province, headquarters_city,
          website_url, overview_summary, operating_status, verification_status, is_public_approved,
          analyst_notes, research_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', 'To Verify', 0, ?, ?)`
      ).run(
        targetCompanyId,
        companyCode,
        legalName,
        commonName,
        `${makeSlug(commonName)}-${companyCode.toLowerCase()}`,
        normalizeCompanyName(legalName),
        typeof body.corporate_group_name === 'string' && body.corporate_group_name.trim()
          ? body.corporate_group_name.trim()
          : null,
        contractorRole,
        typeof body.ownership_type === 'string' && body.ownership_type ? body.ownership_type : 'Private Domestic',
        typeof body.country_of_origin === 'string' && body.country_of_origin.trim()
          ? body.country_of_origin.trim()
          : 'Indonesia',
        `${contractorRole} (${contractorTier})`,
        typeof body.epc_capabilities_summary === 'string' && body.epc_capabilities_summary.trim()
          ? body.epc_capabilities_summary.trim()
          : null,
        typeof body.headquarters_province === 'string' && body.headquarters_province.trim()
          ? body.headquarters_province.trim()
          : null,
        typeof body.headquarters_city === 'string' && body.headquarters_city.trim()
          ? body.headquarters_city.trim()
          : null,
        typeof body.website_url === 'string' && body.website_url.trim() ? body.website_url.trim() : null,
        typeof body.overview_summary === 'string' && body.overview_summary.trim() ? body.overview_summary.trim() : null,
        typeof body.analyst_notes === 'string' && body.analyst_notes.trim() ? body.analyst_notes.trim() : null,
        researchDate
      );

      db.prepare(
        `INSERT OR IGNORE INTO company_aliases (id, company_id, alias_name, normalized_alias, alias_type)
         VALUES (?, ?, ?, ?, 'Abbreviation')`
      ).run(crypto.randomUUID(), targetCompanyId, commonName, normalizeCompanyName(commonName));

      db.prepare(
        `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
         VALUES (?, 'company', ?, 'New EPC contractor record requires verification', 2, 'Pending')`
      ).run(crypto.randomUUID(), targetCompanyId);
    }

    const epcId = crypto.randomUUID();
    const resolvedLegal =
      indonesiaLegal ||
      ((db.prepare('SELECT legal_name FROM companies WHERE id = ?').get(targetCompanyId) as { legal_name: string })
        ?.legal_name || '');

    db.prepare(
      `INSERT INTO epc_profiles (
        id, company_id, contractor_role, contractor_tier, tier_rationale, tier_assessment_date,
        indonesian_legal_entity, indonesia_office_presence, epc_capabilities_summary,
        engineering_capabilities, construction_capabilities, procurement_capabilities,
        commissioning_capabilities, maintenance_capabilities, international_references,
        main_clients, bd_contacts, verification_status, analyst_notes, last_updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify', ?, ?)`
    ).run(
      epcId,
      targetCompanyId,
      contractorRole,
      contractorTier,
      tierRationale,
      researchDate,
      resolvedLegal,
      officePresence,
      typeof body.epc_capabilities_summary === 'string' ? body.epc_capabilities_summary.trim() || null : null,
      typeof body.engineering_capabilities === 'string' ? body.engineering_capabilities.trim() || null : null,
      typeof body.construction_capabilities === 'string' ? body.construction_capabilities.trim() || null : null,
      typeof body.procurement_capabilities === 'string' ? body.procurement_capabilities.trim() || null : null,
      typeof body.commissioning_capabilities === 'string' ? body.commissioning_capabilities.trim() || null : null,
      typeof body.maintenance_capabilities === 'string' ? body.maintenance_capabilities.trim() || null : null,
      typeof body.international_references === 'string' ? body.international_references.trim() || null : null,
      typeof body.main_clients === 'string' ? body.main_clients.trim() || null : null,
      typeof body.bd_contacts === 'string' ? body.bd_contacts.trim() || null : null,
      typeof body.analyst_notes === 'string' ? body.analyst_notes.trim() || null : null,
      researchDate
    );

    const epcCategoryIds = Array.isArray(body.epc_category_ids)
      ? body.epc_category_ids.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
    epcCategoryIds.forEach((catId, idx) => {
      db.prepare(
        `INSERT OR IGNORE INTO epc_company_categories (id, company_id, epc_category_id, is_primary)
         VALUES (?, ?, ?, ?)`
      ).run(crypto.randomUUID(), targetCompanyId, catId, idx === 0 ? 1 : 0);

      const catMeta = db
        .prepare('SELECT market_category_id FROM epc_contractor_categories WHERE id = ?')
        .get(catId) as { market_category_id: string | null } | undefined;
      if (catMeta?.market_category_id) {
        db.prepare(
          `INSERT OR IGNORE INTO company_market_links (id, company_id, market_category_id, is_primary, verification_status)
           VALUES (?, ?, ?, ?, 'To Verify')`
        ).run(crypto.randomUUID(), targetCompanyId, catMeta.market_category_id, idx === 0 ? 1 : 0);
      }
    });

    const capIds = Array.isArray(body.capability_ids)
      ? body.capability_ids.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
    for (const capId of capIds) {
      db.prepare(
        `INSERT OR IGNORE INTO epc_company_capabilities (id, company_id, capability_id, evidence_notes, verification_status)
         VALUES (?, ?, ?, 'Registered on contractor onboarding.', 'To Verify')`
      ).run(crypto.randomUUID(), targetCompanyId, capId);
    }

    if (typeof body.source_url === 'string' && body.source_url.trim()) {
      const srcId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO sources (id, source_url, publisher, title, source_type, created_by)
         VALUES (?, ?, ?, ?, 'Corporate Filing', ?)`
      ).run(
        srcId,
        body.source_url.trim(),
        resolvedLegal,
        `${resolvedLegal} EPC Profile Reference`,
        req.user!.id
      );
      db.prepare(
        `INSERT OR IGNORE INTO entity_source_links (id, entity_type, entity_id, source_id, research_date)
         VALUES (?, 'company', ?, ?, ?)`
      ).run(crypto.randomUUID(), targetCompanyId, srcId, researchDate);
    }

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'REGISTER_EPC_CONTRACTOR',
      schemaName: 'epc',
      tableName: 'epc_profiles',
      recordId: targetCompanyId,
      newValues: { contractor_tier: contractorTier, contractor_role: contractorRole },
    });

    res.status(201).json({ company_id: targetCompanyId, epc_profile_id: epcId });
  });

  app.patch('/api/v1/epc/contractors/:companyId', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const existing = db
      .prepare('SELECT * FROM epc_profiles WHERE company_id = ?')
      .get(req.params.companyId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'HTTP_404', message: 'EPC contractor profile not found.' } });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const today = new Date().toISOString().slice(0, 10);

    db.prepare(
      `UPDATE epc_profiles SET
        contractor_role = COALESCE(?, contractor_role),
        contractor_tier = COALESCE(?, contractor_tier),
        tier_rationale = COALESCE(?, tier_rationale),
        tier_assessment_date = CASE WHEN ? IS NOT NULL THEN ? ELSE tier_assessment_date END,
        indonesian_legal_entity = COALESCE(?, indonesian_legal_entity),
        indonesia_office_presence = COALESCE(?, indonesia_office_presence),
        epc_capabilities_summary = COALESCE(?, epc_capabilities_summary),
        engineering_capabilities = COALESCE(?, engineering_capabilities),
        construction_capabilities = COALESCE(?, construction_capabilities),
        procurement_capabilities = COALESCE(?, procurement_capabilities),
        commissioning_capabilities = COALESCE(?, commissioning_capabilities),
        maintenance_capabilities = COALESCE(?, maintenance_capabilities),
        main_clients = COALESCE(?, main_clients),
        bd_contacts = COALESCE(?, bd_contacts),
        analyst_notes = COALESCE(?, analyst_notes),
        last_updated = ?
       WHERE company_id = ?`
    ).run(
      typeof body.contractor_role === 'string' ? body.contractor_role : null,
      typeof body.contractor_tier === 'string' ? body.contractor_tier : null,
      typeof body.tier_rationale === 'string' ? body.tier_rationale : null,
      typeof body.contractor_tier === 'string' ? today : null,
      today,
      typeof body.indonesian_legal_entity === 'string' ? body.indonesian_legal_entity : null,
      typeof body.indonesia_office_presence === 'string' ? body.indonesia_office_presence : null,
      typeof body.epc_capabilities_summary === 'string' ? body.epc_capabilities_summary : null,
      typeof body.engineering_capabilities === 'string' ? body.engineering_capabilities : null,
      typeof body.construction_capabilities === 'string' ? body.construction_capabilities : null,
      typeof body.procurement_capabilities === 'string' ? body.procurement_capabilities : null,
      typeof body.commissioning_capabilities === 'string' ? body.commissioning_capabilities : null,
      typeof body.maintenance_capabilities === 'string' ? body.maintenance_capabilities : null,
      typeof body.main_clients === 'string' ? body.main_clients : null,
      typeof body.bd_contacts === 'string' ? body.bd_contacts : null,
      typeof body.analyst_notes === 'string' ? body.analyst_notes : null,
      today,
      req.params.companyId
    );

    if (Array.isArray(body.capability_ids)) {
      const capIds = body.capability_ids.filter((x): x is string => typeof x === 'string' && x.length > 0);
      db.prepare('DELETE FROM epc_company_capabilities WHERE company_id = ?').run(req.params.companyId);
      for (const capId of capIds) {
        db.prepare(
          `INSERT INTO epc_company_capabilities (id, company_id, capability_id, evidence_notes, verification_status)
           VALUES (?, ?, ?, 'Updated via EPC capability matrix.', 'Indicated')`
        ).run(crypto.randomUUID(), req.params.companyId, capId);
      }
    }

    if (Array.isArray(body.epc_category_ids)) {
      const catIds = body.epc_category_ids.filter((x): x is string => typeof x === 'string' && x.length > 0);
      db.prepare('DELETE FROM epc_company_categories WHERE company_id = ?').run(req.params.companyId);
      catIds.forEach((catId, idx) => {
        db.prepare(
          `INSERT INTO epc_company_categories (id, company_id, epc_category_id, is_primary)
           VALUES (?, ?, ?, ?)`
        ).run(crypto.randomUUID(), req.params.companyId, catId, idx === 0 ? 1 : 0);
      });
    }

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'UPDATE_EPC_CONTRACTOR',
      schemaName: 'epc',
      tableName: 'epc_profiles',
      recordId: req.params.companyId,
      oldValues: existing,
      newValues: body,
    });

    res.json({ ok: true });
  });

  app.get('/api/v1/epc/projects', requireAuth(READ_ROLES), (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const contractorId =
      typeof req.query.contractor_company_id === 'string' ? req.query.contractor_company_id.trim() : '';
    const marketCatId = typeof req.query.market_category_id === 'string' ? req.query.market_category_id.trim() : '';
    const epcCatId = typeof req.query.epc_category_id === 'string' ? req.query.epc_category_id.trim() : '';
    const contractType = typeof req.query.contract_type === 'string' ? req.query.contract_type.trim() : '';
    const projectStatus = typeof req.query.project_status === 'string' ? req.query.project_status.trim() : '';

    let sql = `
      SELECT pr.*,
             c.company_code AS contractor_code, c.common_name AS contractor_name,
             ep.contractor_tier,
             oc.company_code AS owner_company_code, oc.common_name AS owner_company_name,
             mc.code AS market_code, mc.name AS market_name,
             ec.code AS epc_category_code, ec.name AS epc_category_name
      FROM epc_project_references pr
      JOIN companies c ON c.id = pr.contractor_company_id
      LEFT JOIN epc_profiles ep ON ep.company_id = pr.contractor_company_id
      LEFT JOIN companies oc ON oc.id = pr.owner_company_id
      JOIN market_categories mc ON mc.id = pr.market_category_id
      LEFT JOIN epc_contractor_categories ec ON ec.id = pr.epc_category_id
      WHERE c.archived_at IS NULL
    `;
    const params: string[] = [];

    if (search) {
      sql += ` AND (pr.project_name LIKE ? OR pr.project_code LIKE ? OR pr.project_scope LIKE ? OR pr.owner_name_text LIKE ? OR c.common_name LIKE ? OR pr.project_location LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (contractorId) {
      sql += ` AND pr.contractor_company_id = ?`;
      params.push(contractorId);
    }
    if (marketCatId) {
      sql += ` AND pr.market_category_id = ?`;
      params.push(marketCatId);
    }
    if (epcCatId) {
      sql += ` AND pr.epc_category_id = ?`;
      params.push(epcCatId);
    }
    if (contractType) {
      sql += ` AND pr.contract_type = ?`;
      params.push(contractType);
    }
    if (projectStatus) {
      sql += ` AND pr.project_status = ?`;
      params.push(projectStatus);
    }

    sql += ` ORDER BY pr.project_code ASC`;
    res.json(db.prepare(sql).all(...params));
  });

  app.post('/api/v1/epc/projects', requireAuth(RESEARCH_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const required = [
      'contractor_company_id',
      'project_name',
      'market_category_id',
      'project_location',
      'project_scope',
      'contract_type',
      'project_status',
      'contractor_role',
      'source_url',
    ];
    for (const field of required) {
      if (typeof body[field] !== 'string' || !String(body[field]).trim()) {
        res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: `${field} is required.` } });
        return;
      }
    }

    const id = crypto.randomUUID();
    const projectCode = allocateNextProjectCode(db);

    db.prepare(
      `INSERT INTO epc_project_references (
        id, project_code, contractor_company_id, owner_company_id, owner_name_text,
        project_name, market_category_id, epc_category_id, project_subsector,
        project_location, project_scope, contract_type, project_value_disclosed,
        announcement_date, execution_period, project_status, contractor_role,
        source_url, source_publication_date, verification_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'To Verify')`
    ).run(
      id,
      projectCode,
      String(body.contractor_company_id).trim(),
      typeof body.owner_company_id === 'string' && body.owner_company_id.trim()
        ? body.owner_company_id.trim()
        : null,
      typeof body.owner_name_text === 'string' && body.owner_name_text.trim()
        ? body.owner_name_text.trim()
        : null,
      String(body.project_name).trim(),
      String(body.market_category_id).trim(),
      typeof body.epc_category_id === 'string' && body.epc_category_id.trim() ? body.epc_category_id.trim() : null,
      typeof body.project_subsector === 'string' && body.project_subsector.trim()
        ? body.project_subsector.trim()
        : null,
      String(body.project_location).trim(),
      String(body.project_scope).trim(),
      String(body.contract_type).trim(),
      typeof body.project_value_disclosed === 'string' && body.project_value_disclosed.trim()
        ? body.project_value_disclosed.trim()
        : null,
      typeof body.announcement_date === 'string' && body.announcement_date.trim()
        ? body.announcement_date.trim()
        : null,
      typeof body.execution_period === 'string' && body.execution_period.trim()
        ? body.execution_period.trim()
        : null,
      String(body.project_status).trim(),
      String(body.contractor_role).trim(),
      String(body.source_url).trim(),
      typeof body.source_publication_date === 'string' && body.source_publication_date.trim()
        ? body.source_publication_date.trim()
        : null
    );

    db.prepare(
      `INSERT INTO review_queue (id, entity_type, entity_id, review_reason, priority, status)
       VALUES (?, 'epc_project', ?, ?, 2, 'Pending')`
    ).run(crypto.randomUUID(), id, `Verify EPC project reference ${projectCode}`);

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_EPC_PROJECT',
      schemaName: 'epc',
      tableName: 'epc_project_references',
      recordId: id,
      newValues: { project_code: projectCode, project_name: body.project_name },
    });

    res.status(201).json(db.prepare('SELECT * FROM epc_project_references WHERE id = ?').get(id));
  });

  app.get('/api/v1/epc/bd-opportunities', requireAuth(READ_ROLES), (req, res) => {
    const stage = typeof req.query.opportunity_stage === 'string' ? req.query.opportunity_stage.trim() : '';
    const contractorId =
      typeof req.query.contractor_company_id === 'string' ? req.query.contractor_company_id.trim() : '';

    let sql = `
      SELECT bd.*,
             c.company_code AS contractor_code, c.common_name AS contractor_name,
             ep.contractor_tier,
             pr.project_code, pr.project_name, pr.project_status,
             oc.company_code AS owner_company_code, oc.common_name AS owner_company_name
      FROM epc_bd_opportunities bd
      JOIN companies c ON c.id = bd.contractor_company_id
      LEFT JOIN epc_profiles ep ON ep.company_id = bd.contractor_company_id
      LEFT JOIN epc_project_references pr ON pr.id = bd.project_reference_id
      LEFT JOIN companies oc ON oc.id = bd.owner_company_id
      WHERE c.archived_at IS NULL
    `;
    const params: string[] = [];
    if (stage) {
      sql += ` AND bd.opportunity_stage = ?`;
      params.push(stage);
    }
    if (contractorId) {
      sql += ` AND bd.contractor_company_id = ?`;
      params.push(contractorId);
    }
    sql += ` ORDER BY CASE ep.contractor_tier WHEN 'Tier A' THEN 1 WHEN 'Tier B' THEN 2 ELSE 3 END, bd.updated_at DESC`;

    res.json(db.prepare(sql).all(...params));
  });

  app.post('/api/v1/epc/bd-opportunities', requireAuth(EPC_BD_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    if (!body.contractor_company_id || !body.ita_engagement_role || !body.potential_ita_solution || !body.next_action) {
      res.status(422).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'contractor_company_id, ita_engagement_role, potential_ita_solution, and next_action are required.',
        },
      });
      return;
    }

    const id = crypto.randomUUID();
    const estVal =
      body.estimated_value_usd !== undefined && body.estimated_value_usd !== '' && body.estimated_value_usd !== null
        ? Number(body.estimated_value_usd)
        : null;
    const probPct =
      body.probability_pct !== undefined && body.probability_pct !== '' && body.probability_pct !== null
        ? Number(body.probability_pct)
        : null;

    db.prepare(
      `INSERT INTO epc_bd_opportunities (
        id, contractor_company_id, project_reference_id, owner_company_id,
        ita_engagement_role, potential_ita_solution, opportunity_stage,
        estimated_value_usd, key_stakeholder, engagement_history, next_action,
        probability_pct, expected_closing_date, source_reference, analyst_notes, verification_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Indicated')`
    ).run(
      id,
      String(body.contractor_company_id),
      typeof body.project_reference_id === 'string' && body.project_reference_id ? body.project_reference_id : null,
      typeof body.owner_company_id === 'string' && body.owner_company_id ? body.owner_company_id : null,
      String(body.ita_engagement_role),
      String(body.potential_ita_solution).trim(),
      typeof body.opportunity_stage === 'string' && body.opportunity_stage ? body.opportunity_stage : 'Identified',
      estVal,
      typeof body.key_stakeholder === 'string' ? body.key_stakeholder.trim() || null : null,
      typeof body.engagement_history === 'string' ? body.engagement_history.trim() || null : null,
      String(body.next_action).trim(),
      probPct,
      typeof body.expected_closing_date === 'string' && body.expected_closing_date
        ? body.expected_closing_date
        : null,
      typeof body.source_reference === 'string' ? body.source_reference.trim() || null : null,
      typeof body.analyst_notes === 'string' ? body.analyst_notes.trim() || null : null
    );

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_EPC_BD_OPPORTUNITY',
      schemaName: 'epc',
      tableName: 'epc_bd_opportunities',
      recordId: id,
      newValues: {
        contractor_company_id: body.contractor_company_id,
        ita_engagement_role: body.ita_engagement_role,
      },
    });

    res.status(201).json(db.prepare('SELECT * FROM epc_bd_opportunities WHERE id = ?').get(id));
  });

  app.patch('/api/v1/epc/bd-opportunities/:id', requireAuth(EPC_BD_WRITE_ROLES), (req: AuthedRequest, res) => {
    const existing = db
      .prepare('SELECT * FROM epc_bd_opportunities WHERE id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'HTTP_404', message: 'BD opportunity not found.' } });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const estVal =
      body.estimated_value_usd !== undefined && body.estimated_value_usd !== '' && body.estimated_value_usd !== null
        ? Number(body.estimated_value_usd)
        : null;
    const probPct =
      body.probability_pct !== undefined && body.probability_pct !== '' && body.probability_pct !== null
        ? Number(body.probability_pct)
        : null;

    db.prepare(
      `UPDATE epc_bd_opportunities SET
        ita_engagement_role = COALESCE(?, ita_engagement_role),
        potential_ita_solution = COALESCE(?, potential_ita_solution),
        opportunity_stage = COALESCE(?, opportunity_stage),
        estimated_value_usd = COALESCE(?, estimated_value_usd),
        key_stakeholder = COALESCE(?, key_stakeholder),
        engagement_history = COALESCE(?, engagement_history),
        next_action = COALESCE(?, next_action),
        probability_pct = COALESCE(?, probability_pct),
        expected_closing_date = COALESCE(?, expected_closing_date),
        analyst_notes = COALESCE(?, analyst_notes),
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      typeof body.ita_engagement_role === 'string' ? body.ita_engagement_role : null,
      typeof body.potential_ita_solution === 'string' ? body.potential_ita_solution : null,
      typeof body.opportunity_stage === 'string' ? body.opportunity_stage : null,
      estVal,
      typeof body.key_stakeholder === 'string' ? body.key_stakeholder : null,
      typeof body.engagement_history === 'string' ? body.engagement_history : null,
      typeof body.next_action === 'string' ? body.next_action : null,
      probPct,
      typeof body.expected_closing_date === 'string' ? body.expected_closing_date : null,
      typeof body.analyst_notes === 'string' ? body.analyst_notes : null,
      req.params.id
    );

    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'UPDATE_EPC_BD_OPPORTUNITY',
      schemaName: 'epc',
      tableName: 'epc_bd_opportunities',
      recordId: req.params.id,
      oldValues: existing,
      newValues: body,
    });

    res.json(db.prepare('SELECT * FROM epc_bd_opportunities WHERE id = ?').get(req.params.id));
  });

  // Vite / Static Frontend Serving on Port 3000
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Indonesia Market Intelligence | PT. Inovasi Teknik Asia running on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
