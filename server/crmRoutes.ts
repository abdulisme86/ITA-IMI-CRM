import crypto from 'node:crypto';
import type { Express } from 'express';
import { requireAuth, type AuthedRequest, type UserRole } from './auth.ts';
import { db } from './db.ts';

const READ_ROLES: UserRole[] = [
  'admin',
  'lead_researcher',
  'researcher',
  'reviewer',
  'sales_manager',
  'viewer',
];
const CRM_WRITE_ROLES: UserRole[] = ['admin', 'lead_researcher', 'sales_manager', 'researcher'];

const ALLOWED_REL_STATUS = new Set(['Customer', 'Prospect', 'Partner', 'Inactive']);
const ALLOWED_TIERS = new Set(['Strategic', 'Key', 'Standard']);
const ALLOWED_HEALTH = new Set(['Strong', 'Neutral', 'At Risk']);
const ALLOWED_ACTIVITY_TYPES = new Set([
  'Call',
  'Email',
  'Meeting',
  'Site Visit',
  'Proposal Sent',
  'Note',
  'Follow-up',
]);
const ALLOWED_ACTIVITY_STATUS = new Set(['Open', 'Completed', 'Cancelled']);
const ALLOWED_DOC_TYPES = new Set([
  'Proposal',
  'Quotation',
  'Technical Spec',
  'Contract',
  'Meeting Notes',
  'Company Profile',
  'General',
]);

function isSafeUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function registerCrmRoutes(
  app: Express,
  writeAuditLog: (params: {
    actorUserId: string;
    action: string;
    schemaName: string;
    tableName: string;
    recordId: string;
    oldValues?: unknown;
    newValues?: unknown;
    reason?: string;
  }) => void
): void {
  // Summary metrics for CRM Dashboard
  app.get('/api/v1/crm/summary', requireAuth(READ_ROLES), (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const customers = (
      db
        .prepare("SELECT COUNT(*) AS c FROM crm_accounts WHERE relationship_status = 'Customer'")
        .get() as { c: number }
    ).c;
    const prospects = (
      db
        .prepare("SELECT COUNT(*) AS c FROM crm_accounts WHERE relationship_status = 'Prospect'")
        .get() as { c: number }
    ).c;
    const partners = (
      db
        .prepare("SELECT COUNT(*) AS c FROM crm_accounts WHERE relationship_status = 'Partner'")
        .get() as { c: number }
    ).c;
    const contacts = (
      db.prepare('SELECT COUNT(*) AS c FROM crm_contacts').get() as { c: number }
    ).c;
    const openActivities = (
      db
        .prepare("SELECT COUNT(*) AS c FROM crm_activities WHERE status = 'Open'")
        .get() as { c: number }
    ).c;
    const overdueActivities = (
      db
        .prepare(
          "SELECT COUNT(*) AS c FROM crm_activities WHERE status = 'Open' AND due_date IS NOT NULL AND due_date < ?"
        )
        .get(today) as { c: number }
    ).c;
    const documents = (
      db.prepare('SELECT COUNT(*) AS c FROM crm_documents').get() as { c: number }
    ).c;

    const recentActivities = db
      .prepare(
        `SELECT a.*, c.common_name AS company_name, ct.full_name AS contact_name, u.full_name AS owner_name
         FROM crm_activities a
         JOIN companies c ON c.id = a.company_id
         LEFT JOIN crm_contacts ct ON ct.id = a.contact_id
         LEFT JOIN app_users u ON u.id = a.owner_user_id
         ORDER BY a.activity_date DESC, a.created_at DESC
         LIMIT 8`
      )
      .all();

    res.json({
      customers,
      prospects,
      partners,
      contacts,
      open_activities: openActivities,
      overdue_activities: overdueActivities,
      documents,
      recent_activities: recentActivities,
    });
  });

  // Unified private CRM snapshot for a single company (used by MapDetailPanel)
  app.get('/api/v1/crm/company/:companyId', requireAuth(READ_ROLES), (req, res) => {
    const { companyId } = req.params;
    const account = db
      .prepare(
        `SELECT ca.*, u.full_name AS owner_name
         FROM crm_accounts ca
         LEFT JOIN app_users u ON u.id = ca.owner_user_id
         WHERE ca.company_id = ?`
      )
      .get(companyId);

    const contacts = db
      .prepare(
        `SELECT ct.*, f.name AS facility_name
         FROM crm_contacts ct
         LEFT JOIN facilities f ON f.id = ct.facility_id
         WHERE ct.company_id = ?
         ORDER BY ct.is_primary DESC, ct.full_name ASC`
      )
      .all(companyId);

    const activities = db
      .prepare(
        `SELECT a.*, ct.full_name AS contact_name, u.full_name AS owner_name
         FROM crm_activities a
         LEFT JOIN crm_contacts ct ON ct.id = a.contact_id
         LEFT JOIN app_users u ON u.id = a.owner_user_id
         WHERE a.company_id = ?
         ORDER BY a.activity_date DESC, a.created_at DESC
         LIMIT 20`
      )
      .all(companyId);

    const documents = db
      .prepare(
        `SELECT d.*, u.full_name AS uploaded_by_name
         FROM crm_documents d
         LEFT JOIN app_users u ON u.id = d.uploaded_by
         WHERE d.company_id = ?
         ORDER BY d.created_at DESC
         LIMIT 20`
      )
      .all(companyId);

    res.json({
      account: account || null,
      contacts,
      activities,
      documents,
    });
  });

  // CRM Accounts (Customer / Prospect / Partner / Inactive classification)
  app.get('/api/v1/crm/accounts', requireAuth(READ_ROLES), (req, res) => {
    const status = String(req.query.status || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const clauses: string[] = ['c.archived_at IS NULL'];
    const params: (string | number)[] = [];

    if (status && ALLOWED_REL_STATUS.has(status)) {
      clauses.push('ca.relationship_status = ?');
      params.push(status);
    }
    if (search) {
      clauses.push(
        '(LOWER(c.common_name) LIKE ? OR LOWER(c.legal_name) LIKE ? OR LOWER(COALESCE(c.headquarters_province, \'\')) LIKE ?)'
      );
      const pat = `%${search}%`;
      params.push(pat, pat, pat);
    }

    const rows = db
      .prepare(
        `SELECT
           ca.*,
           c.company_code,
           c.common_name AS company_name,
           c.legal_name,
           c.headquarters_province AS province,
           c.headquarters_city AS city,
           c.verification_status,
           mc.name AS primary_market_name,
           u.full_name AS owner_name,
           (SELECT COUNT(*) FROM crm_contacts ct WHERE ct.company_id = c.id) AS contact_count,
           (SELECT COUNT(*) FROM crm_activities a WHERE a.company_id = c.id AND a.status = 'Open') AS open_activity_count,
           (SELECT COUNT(*) FROM opportunities o WHERE o.company_id = c.id AND o.archived_at IS NULL) AS opportunity_count
         FROM crm_accounts ca
         JOIN companies c ON c.id = ca.company_id
         LEFT JOIN company_market_links cml ON cml.company_id = c.id AND cml.is_primary = 1
         LEFT JOIN market_categories mc ON mc.id = cml.market_category_id
         LEFT JOIN app_users u ON u.id = ca.owner_user_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY ca.updated_at DESC`
      )
      .all(...params);

    res.json(rows);
  });

  app.put('/api/v1/crm/accounts/:companyId', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const { companyId } = req.params;
    const company = db
      .prepare('SELECT id, common_name FROM companies WHERE id = ? AND archived_at IS NULL')
      .get(companyId) as { id: string; common_name: string } | undefined;
    if (!company) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Company not found.' } });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const relStatus = String(body.relationship_status || 'Prospect');
    const tier = String(body.account_tier || 'Standard');
    const health = String(body.health_status || 'Neutral');
    if (!ALLOWED_REL_STATUS.has(relStatus) || !ALLOWED_TIERS.has(tier) || !ALLOWED_HEALTH.has(health)) {
      res.status(400).json({ error: { code: 'INVALID_ENUM', message: 'Invalid CRM account classification.' } });
      return;
    }

    const nextFollowUp = body.next_follow_up_date ? String(body.next_follow_up_date).slice(0, 10) : null;
    const privateNotes = body.private_notes ? String(body.private_notes).trim() : null;
    const ownerUserId = body.owner_user_id ? String(body.owner_user_id) : req.user!.id;

    const existing = db
      .prepare('SELECT * FROM crm_accounts WHERE company_id = ?')
      .get(companyId) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE crm_accounts
         SET relationship_status = ?, account_tier = ?, health_status = ?, owner_user_id = ?,
             next_follow_up_date = ?, private_notes = ?, updated_at = datetime('now')
         WHERE company_id = ?`
      ).run(relStatus, tier, health, ownerUserId, nextFollowUp, privateNotes, companyId);

      writeAuditLog({
        actorUserId: req.user!.id,
        action: 'UPDATE_CRM_ACCOUNT',
        schemaName: 'crm',
        tableName: 'crm_accounts',
        recordId: existing.id,
        oldValues: existing,
        newValues: { company_id: companyId, relationship_status: relStatus, account_tier: tier, health_status: health },
      });
    } else {
      const id = `crma-${crypto.randomUUID().slice(0, 12)}`;
      db.prepare(
        `INSERT INTO crm_accounts (id, company_id, relationship_status, account_tier, health_status, owner_user_id, next_follow_up_date, private_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, companyId, relStatus, tier, health, ownerUserId, nextFollowUp, privateNotes);

      writeAuditLog({
        actorUserId: req.user!.id,
        action: 'CLASSIFY_CRM_ACCOUNT',
        schemaName: 'crm',
        tableName: 'crm_accounts',
        recordId: id,
        newValues: { company_id: companyId, relationship_status: relStatus, account_tier: tier, health_status: health },
      });
    }

    const updated = db
      .prepare(
        `SELECT ca.*, u.full_name AS owner_name, c.common_name AS company_name
         FROM crm_accounts ca
         JOIN companies c ON c.id = ca.company_id
         LEFT JOIN app_users u ON u.id = ca.owner_user_id
         WHERE ca.company_id = ?`
      )
      .get(companyId);
    res.json(updated);
  });

  app.delete('/api/v1/crm/accounts/:companyId', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const { companyId } = req.params;
    const existing = db
      .prepare('SELECT * FROM crm_accounts WHERE company_id = ?')
      .get(companyId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'CRM account record not found.' } });
      return;
    }
    db.prepare('DELETE FROM crm_accounts WHERE company_id = ?').run(companyId);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'REMOVE_CRM_ACCOUNT',
      schemaName: 'crm',
      tableName: 'crm_accounts',
      recordId: existing.id,
      oldValues: existing,
    });
    res.json({ ok: true });
  });

  // CRM Contacts
  app.get('/api/v1/crm/contacts', requireAuth(READ_ROLES), (req, res) => {
    const companyId = String(req.query.company_id || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const clauses: string[] = ['1=1'];
    const params: string[] = [];

    if (companyId) {
      clauses.push('ct.company_id = ?');
      params.push(companyId);
    }
    if (search) {
      const pat = `%${search}%`;
      clauses.push(
        '(LOWER(ct.full_name) LIKE ? OR LOWER(COALESCE(ct.job_title, \'\')) LIKE ? OR LOWER(COALESCE(ct.email, \'\')) LIKE ? OR LOWER(c.common_name) LIKE ?)'
      );
      params.push(pat, pat, pat, pat);
    }

    const rows = db
      .prepare(
        `SELECT ct.*, c.common_name AS company_name, c.company_code, f.name AS facility_name
         FROM crm_contacts ct
         JOIN companies c ON c.id = ct.company_id
         LEFT JOIN facilities f ON f.id = ct.facility_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY ct.is_primary DESC, ct.updated_at DESC`
      )
      .all(...params);
    res.json(rows);
  });

  app.post('/api/v1/crm/contacts', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const companyId = String(body.company_id || '').trim();
    const fullName = String(body.full_name || '').trim();
    if (!companyId || !fullName) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'company_id and full_name are required.' } });
      return;
    }
    const id = `crmc-${crypto.randomUUID().slice(0, 12)}`;
    const isPrimary = body.is_primary ? 1 : 0;
    db.prepare(
      `INSERT INTO crm_contacts (id, company_id, facility_id, full_name, job_title, department, email, phone, role_in_deal, is_primary, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      companyId,
      body.facility_id ? String(body.facility_id) : null,
      fullName,
      body.job_title ? String(body.job_title).trim() : null,
      body.department ? String(body.department).trim() : null,
      body.email ? String(body.email).trim() : null,
      body.phone ? String(body.phone).trim() : null,
      body.role_in_deal ? String(body.role_in_deal).trim() : 'Stakeholder',
      isPrimary,
      body.notes ? String(body.notes).trim() : null
    );
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_CRM_CONTACT',
      schemaName: 'crm',
      tableName: 'crm_contacts',
      recordId: id,
      newValues: { company_id: companyId, full_name: fullName },
    });
    res.status(201).json(db.prepare('SELECT * FROM crm_contacts WHERE id = ?').get(id));
  });

  app.delete('/api/v1/crm/contacts/:id', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT * FROM crm_contacts WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Contact not found.' } });
      return;
    }
    db.prepare('DELETE FROM crm_contacts WHERE id = ?').run(req.params.id);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'DELETE_CRM_CONTACT',
      schemaName: 'crm',
      tableName: 'crm_contacts',
      recordId: req.params.id,
      oldValues: existing,
    });
    res.json({ ok: true });
  });

  // CRM Activities & Follow-ups
  app.get('/api/v1/crm/activities', requireAuth(READ_ROLES), (req, res) => {
    const companyId = String(req.query.company_id || '').trim();
    const status = String(req.query.status || '').trim();
    const clauses: string[] = ['1=1'];
    const params: string[] = [];

    if (companyId) {
      clauses.push('a.company_id = ?');
      params.push(companyId);
    }
    if (status && ALLOWED_ACTIVITY_STATUS.has(status)) {
      clauses.push('a.status = ?');
      params.push(status);
    }

    const rows = db
      .prepare(
        `SELECT a.*, c.common_name AS company_name, f.name AS facility_name, ct.full_name AS contact_name, u.full_name AS owner_name
         FROM crm_activities a
         JOIN companies c ON c.id = a.company_id
         LEFT JOIN facilities f ON f.id = a.facility_id
         LEFT JOIN crm_contacts ct ON ct.id = a.contact_id
         LEFT JOIN app_users u ON u.id = a.owner_user_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY CASE WHEN a.status = 'Open' THEN 0 ELSE 1 END, COALESCE(a.due_date, a.activity_date) ASC, a.created_at DESC`
      )
      .all(...params);
    res.json(rows);
  });

  app.post('/api/v1/crm/activities', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const companyId = String(body.company_id || '').trim();
    const subject = String(body.subject || '').trim();
    const activityType = String(body.activity_type || 'Follow-up');
    const activityDate = String(body.activity_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const status = String(body.status || 'Open');
    if (
      !companyId ||
      !subject ||
      !ALLOWED_ACTIVITY_TYPES.has(activityType) ||
      !ALLOWED_ACTIVITY_STATUS.has(status)
    ) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Invalid or missing activity fields.' } });
      return;
    }
    const id = `crmact-${crypto.randomUUID().slice(0, 12)}`;
    db.prepare(
      `INSERT INTO crm_activities (id, company_id, facility_id, contact_id, opportunity_id, activity_type, subject, summary, activity_date, due_date, status, owner_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      companyId,
      body.facility_id ? String(body.facility_id) : null,
      body.contact_id ? String(body.contact_id) : null,
      body.opportunity_id ? String(body.opportunity_id) : null,
      activityType,
      subject,
      body.summary ? String(body.summary).trim() : null,
      activityDate,
      body.due_date ? String(body.due_date).slice(0, 10) : null,
      status,
      req.user!.id
    );
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'CREATE_CRM_ACTIVITY',
      schemaName: 'crm',
      tableName: 'crm_activities',
      recordId: id,
      newValues: { company_id: companyId, activity_type: activityType, subject, status },
    });
    res.status(201).json(db.prepare('SELECT * FROM crm_activities WHERE id = ?').get(id));
  });

  app.patch('/api/v1/crm/activities/:id', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const existing = db
      .prepare('SELECT * FROM crm_activities WHERE id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Activity not found.' } });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const nextStatus = body.status ? String(body.status) : String(existing.status);
    if (!ALLOWED_ACTIVITY_STATUS.has(nextStatus)) {
      res.status(400).json({ error: { code: 'INVALID_STATUS', message: 'Invalid activity status.' } });
      return;
    }
    db.prepare(
      `UPDATE crm_activities SET status = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextStatus, req.params.id);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'UPDATE_CRM_ACTIVITY',
      schemaName: 'crm',
      tableName: 'crm_activities',
      recordId: req.params.id,
      oldValues: { status: existing.status },
      newValues: { status: nextStatus },
    });
    res.json(db.prepare('SELECT * FROM crm_activities WHERE id = ?').get(req.params.id));
  });

  app.delete('/api/v1/crm/activities/:id', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT * FROM crm_activities WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Activity not found.' } });
      return;
    }
    db.prepare('DELETE FROM crm_activities WHERE id = ?').run(req.params.id);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'DELETE_CRM_ACTIVITY',
      schemaName: 'crm',
      tableName: 'crm_activities',
      recordId: req.params.id,
      oldValues: existing,
    });
    res.json({ ok: true });
  });

  // CRM Documents & Attachments (reference links & metadata)
  app.get('/api/v1/crm/documents', requireAuth(READ_ROLES), (req, res) => {
    const companyId = String(req.query.company_id || '').trim();
    const rows = companyId
      ? db
          .prepare(
            `SELECT d.*, c.common_name AS company_name, u.full_name AS uploaded_by_name
             FROM crm_documents d
             JOIN companies c ON c.id = d.company_id
             LEFT JOIN app_users u ON u.id = d.uploaded_by
             WHERE d.company_id = ?
             ORDER BY d.created_at DESC`
          )
          .all(companyId)
      : db
          .prepare(
            `SELECT d.*, c.common_name AS company_name, u.full_name AS uploaded_by_name
             FROM crm_documents d
             JOIN companies c ON c.id = d.company_id
             LEFT JOIN app_users u ON u.id = d.uploaded_by
             ORDER BY d.created_at DESC
             LIMIT 100`
          )
          .all();
    res.json(rows);
  });

  app.post('/api/v1/crm/documents', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const companyId = String(body.company_id || '').trim();
    const title = String(body.title || '').trim();
    const docType = String(body.document_type || 'General');
    const fileUrl = body.file_url ? String(body.file_url).trim() : null;
    if (!companyId || !title || !ALLOWED_DOC_TYPES.has(docType)) {
      res.status(400).json({ error: { code: 'VALIDATION', message: 'Invalid or missing document fields.' } });
      return;
    }
    if (fileUrl && !isSafeUrl(fileUrl)) {
      res.status(400).json({ error: { code: 'INVALID_URL', message: 'Document URL must start with http:// or https://.' } });
      return;
    }
    const id = `crmd-${crypto.randomUUID().slice(0, 12)}`;
    db.prepare(
      `INSERT INTO crm_documents (id, company_id, facility_id, opportunity_id, title, document_type, file_url, notes, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      companyId,
      body.facility_id ? String(body.facility_id) : null,
      body.opportunity_id ? String(body.opportunity_id) : null,
      title,
      docType,
      fileUrl,
      body.notes ? String(body.notes).trim() : null,
      req.user!.id
    );
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'ADD_CRM_DOCUMENT',
      schemaName: 'crm',
      tableName: 'crm_documents',
      recordId: id,
      newValues: { company_id: companyId, title, document_type: docType },
    });
    res.status(201).json(db.prepare('SELECT * FROM crm_documents WHERE id = ?').get(id));
  });

  app.delete('/api/v1/crm/documents/:id', requireAuth(CRM_WRITE_ROLES), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT * FROM crm_documents WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found.' } });
      return;
    }
    db.prepare('DELETE FROM crm_documents WHERE id = ?').run(req.params.id);
    writeAuditLog({
      actorUserId: req.user!.id,
      action: 'DELETE_CRM_DOCUMENT',
      schemaName: 'crm',
      tableName: 'crm_documents',
      recordId: req.params.id,
      oldValues: existing,
    });
    res.json({ ok: true });
  });
}
