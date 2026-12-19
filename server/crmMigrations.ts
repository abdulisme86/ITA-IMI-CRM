import type { DatabaseSync } from 'node:sqlite';

/**
 * Additive Stage 5 tenant-private CRM schema.
 * Links strictly to existing centralized `companies`, `facilities`, `opportunities`, and `app_users`
 * without creating duplicate company records or seeding mock CRM data.
 */
export function applyCrmMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS crm_accounts (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
      relationship_status TEXT NOT NULL DEFAULT 'Prospect'
        CHECK (relationship_status IN ('Customer', 'Prospect', 'Partner', 'Inactive')),
      account_tier TEXT NOT NULL DEFAULT 'Standard'
        CHECK (account_tier IN ('Strategic', 'Key', 'Standard')),
      health_status TEXT NOT NULL DEFAULT 'Neutral'
        CHECK (health_status IN ('Strong', 'Neutral', 'At Risk')),
      owner_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      next_follow_up_date TEXT,
      private_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_crm_accounts_status ON crm_accounts(relationship_status);

    CREATE TABLE IF NOT EXISTS crm_contacts (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      facility_id TEXT REFERENCES facilities(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      job_title TEXT,
      department TEXT,
      email TEXT,
      phone TEXT,
      role_in_deal TEXT NOT NULL DEFAULT 'Stakeholder',
      is_primary INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_crm_contacts_company ON crm_contacts(company_id);

    CREATE TABLE IF NOT EXISTS crm_activities (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      facility_id TEXT REFERENCES facilities(id) ON DELETE SET NULL,
      contact_id TEXT REFERENCES crm_contacts(id) ON DELETE SET NULL,
      opportunity_id TEXT REFERENCES opportunities(id) ON DELETE SET NULL,
      activity_type TEXT NOT NULL
        CHECK (activity_type IN ('Call', 'Email', 'Meeting', 'Site Visit', 'Proposal Sent', 'Note', 'Follow-up')),
      subject TEXT NOT NULL,
      summary TEXT,
      activity_date TEXT NOT NULL,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'Open'
        CHECK (status IN ('Open', 'Completed', 'Cancelled')),
      owner_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_crm_activities_company ON crm_activities(company_id);
    CREATE INDEX IF NOT EXISTS idx_crm_activities_status ON crm_activities(status);

    CREATE TABLE IF NOT EXISTS crm_documents (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      facility_id TEXT REFERENCES facilities(id) ON DELETE SET NULL,
      opportunity_id TEXT REFERENCES opportunities(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      document_type TEXT NOT NULL DEFAULT 'General'
        CHECK (document_type IN ('Proposal', 'Quotation', 'Technical Spec', 'Contract', 'Meeting Notes', 'Company Profile', 'General')),
      file_url TEXT,
      notes TEXT,
      uploaded_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_crm_documents_company ON crm_documents(company_id);

    CREATE TABLE IF NOT EXISTS crm_alert_states (
      alert_key TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      state TEXT NOT NULL CHECK (state IN ('snoozed', 'dismissed')),
      snooze_until TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (alert_key, user_id)
    );
  `);
}
