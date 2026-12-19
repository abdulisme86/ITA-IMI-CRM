import crypto from 'node:crypto';
import type { Express } from 'express';
import { GoogleGenAI } from '@google/genai';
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
const CRM_WRITE_ROLES: UserRole[] = [
  'admin',
  'lead_researcher',
  'sales_manager',
  'researcher',
];

const VALID_REL_STATUS = new Set(['Customer', 'Prospect', 'Partner', 'Inactive']);
const VALID_ACTIVITY_TYPES = new Set([
  'Call',
  'Email',
  'Meeting',
  'Site Visit',
  'Proposal Sent',
  'Note',
  'Follow-up',
]);
const VALID_DEAL_ROLES = new Set([
  'Decision Maker',
  'Technical Evaluator',
  'Procurement',
  'Champion',
  'Stakeholder',
]);

const VALID_HEALTH_STATUS = new Set(['Strong', 'Neutral', 'At Risk']);

export interface AssistantMapCommand {
  type: 'filter' | 'focus' | 'reset';
  label: string;
  search?: string;
  market_category_id?: string;
  province?: string;
  verification_status?: string;
  crm_filter?: string;
  capex_only?: boolean;
  company_id?: string;
}

export interface AssistantPendingAction {
  id: string;
  kind:
    | 'classify_account'
    | 'create_activity'
    | 'create_contact'
    | 'complete_activity'
    | 'update_account_follow_up';
  summary: string;
  company_id: string;
  company_name: string;
  payload: Record<string, string | null>;
}

export type CrmAlertSeverity = 'critical' | 'warning' | 'info';
export type CrmAlertCategory = 'follow_up' | 'pipeline' | 'opportunity' | 'account';

export interface CrmAlertItem {
  alert_key: string;
  severity: CrmAlertSeverity;
  category: CrmAlertCategory;
  title: string;
  description: string;
  recommended_action: string;
  due_date: string | null;
  company_id: string | null;
  company_name: string | null;
  target_route: string;
  ask_prompt: string;
  activity_id?: string | null;
  estimated_value_usd?: number | null;
  stage?: string | null;
}

function diffDaysFromToday(dateStr: string | null | undefined, todayIso: string): number | null {
  if (!dateStr) return null;
  const clean = dateStr.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const d = Date.parse(`${clean}T00:00:00Z`);
  const t = Date.parse(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(d) || Number.isNaN(t)) return null;
  return Math.round((d - t) / 86400000);
}

function buildCrmAlerts(userId?: string) {
  const today = new Date().toISOString().slice(0, 10);
  const rawAlerts: CrmAlertItem[] = [];

  // 1. Open CRM activities & follow-ups
  const openActivities = db
    .prepare(
      `SELECT a.id, a.company_id, c.common_name AS company_name, a.activity_type,
              a.subject, a.due_date, a.activity_date, a.summary
       FROM crm_activities a
       JOIN companies c ON c.id = a.company_id
       WHERE a.status = 'Open' AND c.archived_at IS NULL
       ORDER BY COALESCE(a.due_date, a.activity_date) ASC
       LIMIT 50`
    )
    .all() as Array<{
    id: string;
    company_id: string;
    company_name: string;
    activity_type: string;
    subject: string;
    due_date: string | null;
    activity_date: string;
    summary: string | null;
  }>;

  for (const act of openActivities) {
    const days = diffDaysFromToday(act.due_date, today);
    if (days !== null && days < 0) {
      rawAlerts.push({
        alert_key: `activity_overdue:${act.id}`,
        severity: 'critical',
        category: 'follow_up',
        title: `Follow-up terlambat (${Math.abs(days)} hari): ${act.subject}`,
        description: `${act.company_name} · ${act.activity_type} jatuh tempo ${act.due_date}.`,
        recommended_action: `Segera hubungi PIC ${act.company_name}, selesaikan "${act.subject}", atau jadwalkan ulang tanggal follow-up.`,
        due_date: act.due_date,
        company_id: act.company_id,
        company_name: act.company_name,
        target_route: 'activities',
        ask_prompt: `Follow-up "${act.subject}" untuk ${act.company_name} sudah terlambat ${Math.abs(days)} hari (jatuh tempo ${act.due_date}). Beri saran pesan follow-up singkat dan langkah selanjutnya.`,
        activity_id: act.id,
      });
    } else if (days !== null && days === 0) {
      rawAlerts.push({
        alert_key: `activity_today:${act.id}`,
        severity: 'warning',
        category: 'follow_up',
        title: `Jatuh tempo hari ini: ${act.subject}`,
        description: `${act.company_name} · ${act.activity_type} dijadwalkan hari ini (${act.due_date}).`,
        recommended_action: `Prioritaskan eksekusi "${act.subject}" hari ini dan catat ringkasan hasilnya setelah selesai.`,
        due_date: act.due_date,
        company_id: act.company_id,
        company_name: act.company_name,
        target_route: 'activities',
        ask_prompt: `Saya memiliki follow-up hari ini "${act.subject}" dengan ${act.company_name}. Buatkan checklist persiapan singkat dan poin diskusi utama.`,
        activity_id: act.id,
      });
    } else if (days !== null && days > 0 && days <= 3) {
      rawAlerts.push({
        alert_key: `activity_soon:${act.id}`,
        severity: 'warning',
        category: 'follow_up',
        title: `Follow-up dalam ${days} hari: ${act.subject}`,
        description: `${act.company_name} · ${act.activity_type} jatuh tempo ${act.due_date}.`,
        recommended_action: `Siapkan materi teknis atau konfirmasi jadwal sebelum ${act.due_date}.`,
        due_date: act.due_date,
        company_id: act.company_id,
        company_name: act.company_name,
        target_route: 'activities',
        ask_prompt: `Siapkan poin persiapan untuk follow-up "${act.subject}" dengan ${act.company_name} pada ${act.due_date}.`,
        activity_id: act.id,
      });
    } else if (days !== null && days > 3 && days <= 7) {
      rawAlerts.push({
        alert_key: `activity_upcoming:${act.id}`,
        severity: 'info',
        category: 'follow_up',
        title: `Pengingat minggu ini (${days} hari lagi): ${act.subject}`,
        description: `${act.company_name} · ${act.activity_type} dijadwalkan ${act.due_date}.`,
        recommended_action: `Review histori interaksi ${act.company_name} agar follow-up tepat sasaran.`,
        due_date: act.due_date,
        company_id: act.company_id,
        company_name: act.company_name,
        target_route: 'activities',
        ask_prompt: `Ringkas profil dan konteks CRM ${act.company_name} untuk persiapan follow-up ${act.due_date}.`,
        activity_id: act.id,
      });
    } else if (days === null) {
      rawAlerts.push({
        alert_key: `activity_no_due:${act.id}`,
        severity: 'info',
        category: 'follow_up',
        title: `Aktivitas terbuka tanpa tenggat: ${act.subject}`,
        description: `${act.company_name} · ${act.activity_type} belum memiliki due date.`,
        recommended_action: `Tetapkan tanggal jatuh tempo agar alarm pengingat bekerja otomatis.`,
        due_date: null,
        company_id: act.company_id,
        company_name: act.company_name,
        target_route: 'activities',
        ask_prompt: `Beri saran jadwal follow-up yang ideal untuk aktivitas terbuka "${act.subject}" di ${act.company_name}.`,
        activity_id: act.id,
      });
    }
  }

  // 2. CRM Accounts health, next follow-up & coverage coaching
  const accounts = db
    .prepare(
      `SELECT ca.id, ca.company_id, c.common_name AS company_name, ca.relationship_status,
              ca.account_tier, ca.health_status, ca.next_follow_up_date,
              (SELECT COUNT(*) FROM crm_contacts ct WHERE ct.company_id = ca.company_id) AS contact_count,
              (SELECT COUNT(*) FROM crm_activities a WHERE a.company_id = ca.company_id AND a.status = 'Open') AS open_act_count
       FROM crm_accounts ca
       JOIN companies c ON c.id = ca.company_id
       WHERE c.archived_at IS NULL AND ca.relationship_status IN ('Customer', 'Prospect', 'Partner')
       LIMIT 50`
    )
    .all() as Array<{
    id: string;
    company_id: string;
    company_name: string;
    relationship_status: string;
    account_tier: string;
    health_status: string;
    next_follow_up_date: string | null;
    contact_count: number;
    open_act_count: number;
  }>;

  for (const acc of accounts) {
    if (acc.health_status === 'At Risk') {
      rawAlerts.push({
        alert_key: `account_at_risk:${acc.company_id}`,
        severity: 'critical',
        category: 'account',
        title: `Akun berisiko (At Risk): ${acc.company_name}`,
        description: `${acc.relationship_status} · ${acc.account_tier} Tier ditandai At Risk.`,
        recommended_action: `Jadwalkan evaluasi hubungan / executive call minggu ini untuk memulihkan status akun.`,
        due_date: acc.next_follow_up_date,
        company_id: acc.company_id,
        company_name: acc.company_name,
        target_route: acc.relationship_status === 'Customer' ? 'customers' : 'prospects',
        ask_prompt: `Akun ${acc.company_name} (${acc.relationship_status}, Tier ${acc.account_tier}) berstatus At Risk. Beri saran rencana pemulihan hubungan dan buatkan usulan jadwal follow-up.`,
      });
    }

    const fDays = diffDaysFromToday(acc.next_follow_up_date, today);
    if (fDays !== null && fDays < 0) {
      rawAlerts.push({
        alert_key: `account_followup_overdue:${acc.company_id}`,
        severity: 'critical',
        category: 'account',
        title: `Jadwal follow-up akun lewat ${Math.abs(fDays)} hari: ${acc.company_name}`,
        description: `${acc.relationship_status} · Target follow-up akun ${acc.next_follow_up_date}.`,
        recommended_action: `Hubungi ${acc.company_name} segera dan perbarui Next Follow-up Date.`,
        due_date: acc.next_follow_up_date,
        company_id: acc.company_id,
        company_name: acc.company_name,
        target_route: acc.relationship_status === 'Customer' ? 'customers' : 'prospects',
        ask_prompt: `Jadwal follow-up akun ${acc.company_name} sudah lewat (${acc.next_follow_up_date}). Buatkan usulan aktivitas follow-up baru dan saran topik pembahasan.`,
      });
    } else if (fDays !== null && fDays >= 0 && fDays <= 3) {
      rawAlerts.push({
        alert_key: `account_followup_soon:${acc.company_id}`,
        severity: 'warning',
        category: 'account',
        title:
          fDays === 0
            ? `Follow-up akun hari ini: ${acc.company_name}`
            : `Follow-up akun dalam ${fDays} hari: ${acc.company_name}`,
        description: `${acc.relationship_status} · Target tanggal ${acc.next_follow_up_date}.`,
        recommended_action: `Pastikan ada agenda konkret dan PIC yang akan dihubungi.`,
        due_date: acc.next_follow_up_date,
        company_id: acc.company_id,
        company_name: acc.company_name,
        target_route: acc.relationship_status === 'Customer' ? 'customers' : 'prospects',
        ask_prompt: `Beri saran agenda follow-up untuk akun ${acc.company_name} (${acc.relationship_status}).`,
      });
    }

    if (acc.contact_count === 0) {
      rawAlerts.push({
        alert_key: `account_no_contact:${acc.company_id}`,
        severity: 'info',
        category: 'account',
        title: `Belum ada kontak PIC: ${acc.company_name}`,
        description: `Akun ${acc.relationship_status} ini belum memiliki stakeholder di CRM.`,
        recommended_action: `Identifikasi minimal 1 Decision Maker atau Technical Evaluator lalu tambahkan ke Kontak.`,
        due_date: null,
        company_id: acc.company_id,
        company_name: acc.company_name,
        target_route: 'contacts',
        ask_prompt: `Akun ${acc.company_name} belum punya kontak PIC. Peran stakeholder apa saja yang sebaiknya dicari dan ditambahkan untuk pendekatan B2B industri?`,
      });
    }

    if (acc.open_act_count === 0 && !acc.next_follow_up_date) {
      rawAlerts.push({
        alert_key: `account_no_next_step:${acc.company_id}`,
        severity: 'info',
        category: 'account',
        title: `Belum ada rencana tindak lanjut: ${acc.company_name}`,
        description: `Akun ${acc.relationship_status} tidak memiliki aktivitas terbuka atau jadwal follow-up.`,
        recommended_action: `Tetapkan 1 langkah follow-up berikutnya agar hubungan tidak dingin (stalled).`,
        due_date: null,
        company_id: acc.company_id,
        company_name: acc.company_name,
        target_route: acc.relationship_status === 'Customer' ? 'customers' : 'prospects',
        ask_prompt: `Sarankan langkah follow-up pertama yang efektif untuk ${acc.company_name} (${acc.relationship_status}) berdasarkan profil industrinya.`,
      });
    }
  }

  // 3. Industrial Opportunities (Sales Pipeline)
  const opps = db
    .prepare(
      `SELECT o.id, o.company_id, c.common_name AS company_name, o.title,
              o.opportunity_stage, o.estimated_value_usd, o.verification_status, o.updated_at,
              (SELECT COUNT(*) FROM crm_activities a WHERE a.company_id = o.company_id AND a.status = 'Open') AS open_act_count
       FROM opportunities o
       JOIN companies c ON c.id = o.company_id
       WHERE o.archived_at IS NULL AND o.opportunity_stage NOT IN ('Won', 'Lost')
       ORDER BY COALESCE(o.estimated_value_usd, 0) DESC, o.updated_at ASC
       LIMIT 30`
    )
    .all() as Array<{
    id: string;
    company_id: string;
    company_name: string;
    title: string;
    opportunity_stage: string;
    estimated_value_usd: number | null;
    verification_status: string;
    updated_at: string;
    open_act_count: number;
  }>;

  for (const opp of opps) {
    const updatedDays = diffDaysFromToday(opp.updated_at, today);
    const staleDays = updatedDays !== null ? Math.abs(updatedDays) : 0;
    const valueText = opp.estimated_value_usd
      ? `USD ${Number(opp.estimated_value_usd).toLocaleString()}`
      : 'nilai belum diisi';

    if (opp.open_act_count === 0) {
      rawAlerts.push({
        alert_key: `opp_no_followup:${opp.id}`,
        severity:
          opp.opportunity_stage === 'Proposal' || opp.opportunity_stage === 'Negotiation'
            ? 'critical'
            : 'warning',
        category: 'pipeline',
        title: `Opportunity belum punya follow-up: ${opp.title}`,
        description: `${opp.company_name} · Tahap ${opp.opportunity_stage} (${valueText}) belum memiliki aktivitas terbuka di CRM.`,
        recommended_action: `Buat jadwal follow-up atau klasifikasikan ${opp.company_name} sebagai Prospect agar pipeline tetap bergerak.`,
        due_date: null,
        company_id: opp.company_id,
        company_name: opp.company_name,
        target_route: 'sales-pipeline',
        ask_prompt: `Opportunity "${opp.title}" di ${opp.company_name} (tahap ${opp.opportunity_stage}, ${valueText}) belum memiliki aktivitas follow-up terbuka. Beri saran strategi berikutnya dan usulkan pembuatan follow-up di CRM.`,
        estimated_value_usd: opp.estimated_value_usd,
        stage: opp.opportunity_stage,
      });
    } else if (staleDays >= 14) {
      rawAlerts.push({
        alert_key: `opp_stalled:${opp.id}`,
        severity: 'warning',
        category: 'pipeline',
        title: `Pipeline stagnan (${staleDays} hari): ${opp.title}`,
        description: `${opp.company_name} · Tahap ${opp.opportunity_stage} belum diperbarui selama ${staleDays} hari.`,
        recommended_action: `Evaluasi hambatan di tahap ${opp.opportunity_stage} dan jadwalkan status check dengan pengambil keputusan.`,
        due_date: null,
        company_id: opp.company_id,
        company_name: opp.company_name,
        target_route: 'sales-pipeline',
        ask_prompt: `Opportunity "${opp.title}" di ${opp.company_name} sudah ${staleDays} hari tanpa pembaruan pada tahap ${opp.opportunity_stage}. Apa rekomendasi taktis untuk menggerakkan deal ini?`,
        estimated_value_usd: opp.estimated_value_usd,
        stage: opp.opportunity_stage,
      });
    }

    if (opp.verification_status !== 'Verified') {
      rawAlerts.push({
        alert_key: `opp_unverified:${opp.id}`,
        severity: 'info',
        category: 'opportunity',
        title: `Perlu verifikasi opportunity: ${opp.title}`,
        description: `${opp.company_name} · Status masih "${opp.verification_status}" (${valueText}).`,
        recommended_action: `Validasi ruang lingkup teknis dan estimasi nilai proyek sebelum mengajukan proposal resmi.`,
        due_date: null,
        company_id: opp.company_id,
        company_name: opp.company_name,
        target_route: 'opportunities',
        ask_prompt: `Bantu saya menyusun daftar pertanyaan validasi untuk opportunity "${opp.title}" di ${opp.company_name} yang masih berstatus ${opp.verification_status}.`,
        estimated_value_usd: opp.estimated_value_usd,
        stage: opp.opportunity_stage,
      });
    }
  }

  // 4. EPC BD Opportunities (next actions & closing deadlines)
  let epcOpps: Array<{
    id: string;
    contractor_company_id: string;
    contractor_name: string;
    opportunity_stage: string;
    estimated_value_usd: number | null;
    expected_closing_date: string | null;
    next_action: string;
    potential_ita_solution: string;
  }> = [];

  try {
    epcOpps = db
      .prepare(
        `SELECT eb.id, eb.contractor_company_id, c.common_name AS contractor_name,
                eb.opportunity_stage, eb.estimated_value_usd, eb.expected_closing_date,
                eb.next_action, eb.potential_ita_solution
         FROM epc_bd_opportunities eb
         JOIN companies c ON c.id = eb.contractor_company_id
         WHERE eb.opportunity_stage NOT IN ('Won', 'Lost', 'On Hold')
         ORDER BY COALESCE(eb.expected_closing_date, '9999-12-31') ASC
         LIMIT 25`
      )
      .all() as typeof epcOpps;
  } catch {
    epcOpps = [];
  }

  for (const eb of epcOpps) {
    const closeDays = diffDaysFromToday(eb.expected_closing_date, today);
    if (closeDays !== null && closeDays < 0) {
      rawAlerts.push({
        alert_key: `epc_overdue:${eb.id}`,
        severity: 'critical',
        category: 'opportunity',
        title: `Target closing EPC terlewat: ${eb.contractor_name}`,
        description: `Tahap ${eb.opportunity_stage} · Target ${eb.expected_closing_date}. Next action: ${eb.next_action}`,
        recommended_action: eb.next_action,
        due_date: eb.expected_closing_date,
        company_id: eb.contractor_company_id,
        company_name: eb.contractor_name,
        target_route: 'industry-intelligence',
        ask_prompt: `Opportunity EPC dengan ${eb.contractor_name} (${eb.potential_ita_solution}) melewati target closing ${eb.expected_closing_date}. Beri saran langkah eskalasi dan follow-up.`,
        estimated_value_usd: eb.estimated_value_usd,
        stage: eb.opportunity_stage,
      });
    } else if (closeDays !== null && closeDays <= 45) {
      rawAlerts.push({
        alert_key: `epc_closing_soon:${eb.id}`,
        severity: 'warning',
        category: 'opportunity',
        title: `Target closing EPC dalam ${closeDays} hari: ${eb.contractor_name}`,
        description: `Tahap ${eb.opportunity_stage} · ${eb.next_action}`,
        recommended_action: eb.next_action,
        due_date: eb.expected_closing_date,
        company_id: eb.contractor_company_id,
        company_name: eb.contractor_name,
        target_route: 'industry-intelligence',
        ask_prompt: `Bantu rencanakan follow-up untuk opportunity EPC ${eb.contractor_name} menjelang target ${eb.expected_closing_date}.`,
        estimated_value_usd: eb.estimated_value_usd,
        stage: eb.opportunity_stage,
      });
    } else if (eb.opportunity_stage === 'Technical Pre-Qualification' || eb.opportunity_stage === 'Target Outreach') {
      rawAlerts.push({
        alert_key: `epc_action:${eb.id}`,
        severity: 'warning',
        category: 'pipeline',
        title: `Tindak lanjut EPC (${eb.opportunity_stage}): ${eb.contractor_name}`,
        description: `${eb.potential_ita_solution}${eb.expected_closing_date ? ` · Target ${eb.expected_closing_date}` : ''}`,
        recommended_action: eb.next_action,
        due_date: eb.expected_closing_date,
        company_id: eb.contractor_company_id,
        company_name: eb.contractor_name,
        target_route: 'industry-intelligence',
        ask_prompt: `Untuk peluang EPC ${eb.contractor_name} tahap ${eb.opportunity_stage} dengan next action "${eb.next_action}", buatkan saran pendekatan teknis dan usulan aktivitas follow-up di CRM.`,
        estimated_value_usd: eb.estimated_value_usd,
        stage: eb.opportunity_stage,
      });
    } else if (eb.estimated_value_usd === null) {
      rawAlerts.push({
        alert_key: `epc_missing_value:${eb.id}`,
        severity: 'info',
        category: 'opportunity',
        title: `Estimasi nilai belum diisi: ${eb.contractor_name}`,
        description: `Tahap ${eb.opportunity_stage} · ${eb.potential_ita_solution}.`,
        recommended_action: `Lengkapi estimasi nilai proyek (USD) agar analisis nilai pipeline lebih akurat. Langkah berikutnya: ${eb.next_action}`,
        due_date: eb.expected_closing_date,
        company_id: eb.contractor_company_id,
        company_name: eb.contractor_name,
        target_route: 'industry-intelligence',
        ask_prompt: `Beri saran tindak lanjut dan kualifikasi nilai proyek untuk peluang EPC ${eb.contractor_name} (${eb.potential_ita_solution}).`,
        estimated_value_usd: null,
        stage: eb.opportunity_stage,
      });
    }
  }

  // Filter out per-user snoozed/dismissed alerts
  const suppressedKeys = new Set<string>();
  if (userId) {
    try {
      const states = db
        .prepare('SELECT alert_key, state, snooze_until FROM crm_alert_states WHERE user_id = ?')
        .all(userId) as Array<{ alert_key: string; state: string; snooze_until: string | null }>;
      for (const s of states) {
        if (s.state === 'dismissed') {
          suppressedKeys.add(s.alert_key);
        } else if (s.state === 'snoozed' && s.snooze_until && s.snooze_until >= today) {
          suppressedKeys.add(s.alert_key);
        }
      }
    } catch {
      // ignore if table not yet migrated
    }
  }

  const severityOrder: Record<CrmAlertSeverity, number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };

  const activeAlerts = rawAlerts
    .filter((a) => !suppressedKeys.has(a.alert_key))
    .sort((a, b) => {
      const sDiff = severityOrder[a.severity] - severityOrder[b.severity];
      if (sDiff !== 0) return sDiff;
      const ad = a.due_date || '9999-12-31';
      const bd = b.due_date || '9999-12-31';
      return ad.localeCompare(bd);
    });

  const critical = activeAlerts.filter((a) => a.severity === 'critical').length;
  const warning = activeAlerts.filter((a) => a.severity === 'warning').length;
  const info = activeAlerts.filter((a) => a.severity === 'info').length;

  return {
    generated_at: new Date().toISOString(),
    summary: {
      critical,
      warning,
      info,
      total: activeAlerts.length,
      snoozed_or_dismissed: rawAlerts.length - activeAlerts.length,
    },
    alerts: activeAlerts,
  };
}

interface AuditWriter {
  (params: {
    actorUserId: string;
    action: string;
    schemaName: string;
    tableName: string;
    recordId: string;
    oldValues?: unknown;
    newValues?: unknown;
    reason?: string;
  }): void;
}

function getWorkspaceSummaryTool() {
  const totalCompanies = (
    db.prepare('SELECT COUNT(*) AS cnt FROM companies WHERE archived_at IS NULL').get() as { cnt: number }
  ).cnt;
  const totalFacilities = (
    db.prepare('SELECT COUNT(*) AS cnt FROM facilities WHERE archived_at IS NULL').get() as { cnt: number }
  ).cnt;
  const mappedFacilities = (
    db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM facilities WHERE archived_at IS NULL AND latitude IS NOT NULL AND longitude IS NOT NULL'
      )
      .get() as { cnt: number }
  ).cnt;
  const totalEpc = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM epc_profiles ep
         JOIN companies c ON c.id = ep.company_id
         WHERE c.archived_at IS NULL`
      )
      .get() as { cnt: number }
  ).cnt;

  const statusRows = db
    .prepare(
      `SELECT verification_status, COUNT(*) AS cnt
       FROM companies WHERE archived_at IS NULL
       GROUP BY verification_status`
    )
    .all() as Array<{ verification_status: string; cnt: number }>;

  const categories = db
    .prepare(
      `SELECT mc.code, mc.name, COUNT(DISTINCT cml.company_id) AS company_count
       FROM market_categories mc
       LEFT JOIN company_market_links cml ON cml.market_category_id = mc.id
       LEFT JOIN companies c ON c.id = cml.company_id AND c.archived_at IS NULL
       GROUP BY mc.id
       ORDER BY mc.display_order ASC`
    )
    .all() as Array<{ code: string; name: string; company_count: number }>;

  const capexCount = (db.prepare('SELECT COUNT(*) AS cnt FROM capex_projects').get() as { cnt: number }).cnt;
  const opexCount = (db.prepare('SELECT COUNT(*) AS cnt FROM opex_needs').get() as { cnt: number }).cnt;
  const opps = db
    .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(estimated_value_usd), 0) AS total_usd FROM opportunities')
    .get() as { cnt: number; total_usd: number };

  const customers = (
    db.prepare("SELECT COUNT(*) AS cnt FROM crm_accounts WHERE relationship_status = 'Customer'").get() as {
      cnt: number;
    }
  ).cnt;
  const prospects = (
    db.prepare("SELECT COUNT(*) AS cnt FROM crm_accounts WHERE relationship_status = 'Prospect'").get() as {
      cnt: number;
    }
  ).cnt;
  const contacts = (db.prepare('SELECT COUNT(*) AS cnt FROM crm_contacts').get() as { cnt: number }).cnt;
  const openActivities = (
    db.prepare("SELECT COUNT(*) AS cnt FROM crm_activities WHERE status = 'Open'").get() as { cnt: number }
  ).cnt;

  return {
    provenance: 'Verified & Live Workspace Database Counts',
    companies: {
      total: totalCompanies,
      by_verification_status: statusRows,
      by_market_category: categories,
    },
    facilities: { total: totalFacilities, with_coordinates: mappedFacilities },
    epc_contractors: totalEpc,
    commercial_intelligence: {
      capex_projects: capexCount,
      opex_needs: opexCount,
      opportunities: opps.cnt,
      pipeline_value_usd: opps.total_usd,
    },
    tenant_private_crm: {
      customers,
      prospects,
      contacts,
      open_activities: openActivities,
    },
  };
}

function searchCompaniesTool(args: Record<string, unknown>) {
  const search = typeof args.query === 'string' ? args.query.trim() : '';
  const marketCode = typeof args.market_code === 'string' ? args.market_code.trim().toUpperCase() : '';
  const province = typeof args.province === 'string' ? args.province.trim() : '';
  const verification = typeof args.verification_status === 'string' ? args.verification_status.trim() : '';
  const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 15);

  let sql = `
    SELECT DISTINCT c.id, c.company_code, c.common_name, c.legal_name,
           c.headquarters_province AS province, c.headquarters_city AS city,
           c.verification_status, c.operating_status,
           mc.code AS market_code, mc.name AS market_name,
           ca.relationship_status AS crm_status,
           (SELECT COUNT(*) FROM facilities f WHERE f.company_id = c.id AND f.archived_at IS NULL) AS facility_count
    FROM companies c
    LEFT JOIN company_market_links cml ON cml.company_id = c.id AND cml.is_primary = 1
    LEFT JOIN market_categories mc ON mc.id = cml.market_category_id
    LEFT JOIN crm_accounts ca ON ca.company_id = c.id
    WHERE c.archived_at IS NULL
  `;
  const params: Array<string | number> = [];

  if (search) {
    sql += ` AND (LOWER(c.common_name) LIKE ? OR LOWER(c.legal_name) LIKE ? OR LOWER(COALESCE(c.main_commodities, '')) LIKE ? OR LOWER(COALESCE(c.overview_summary, '')) LIKE ?)`;
    const pat = `%${search.toLowerCase()}%`;
    params.push(pat, pat, pat, pat);
  }
  if (marketCode) {
    sql += ` AND UPPER(mc.code) = ?`;
    params.push(marketCode);
  }
  if (province) {
    sql += ` AND LOWER(COALESCE(c.headquarters_province, '')) LIKE ?`;
    params.push(`%${province.toLowerCase()}%`);
  }
  if (verification) {
    sql += ` AND c.verification_status = ?`;
    params.push(verification);
  }

  sql += ` ORDER BY c.common_name ASC LIMIT ?`;
  params.push(limit);

  const rows = db.prepare(sql).all(...params);
  return { count: rows.length, companies: rows };
}

function getCompanyBriefTool(args: Record<string, unknown>) {
  const companyId = typeof args.company_id === 'string' ? args.company_id.trim() : '';
  const nameLookup = typeof args.company_name === 'string' ? args.company_name.trim() : '';

  let company = companyId
    ? (db
        .prepare('SELECT id, company_code, legal_name, common_name, corporate_group_name, ownership_type, country_of_origin, main_commodities, headquarters_province, headquarters_city, operating_status, verification_status, overview_summary, updated_at FROM companies WHERE id = ? AND archived_at IS NULL')
        .get(companyId) as Record<string, unknown> | undefined)
    : undefined;

  if (!company && nameLookup) {
    company = db
      .prepare(
        `SELECT id, company_code, legal_name, common_name, corporate_group_name, ownership_type, country_of_origin, main_commodities, headquarters_province, headquarters_city, operating_status, verification_status, overview_summary, updated_at
         FROM companies
         WHERE archived_at IS NULL AND (LOWER(common_name) LIKE ? OR LOWER(legal_name) LIKE ?)
         LIMIT 1`
      )
      .get(`%${nameLookup.toLowerCase()}%`, `%${nameLookup.toLowerCase()}%`) as
      | Record<string, unknown>
      | undefined;
  }

  if (!company) {
    return { error: 'Company not found in database.' };
  }

  const id = String(company.id);
  const facilities = db
    .prepare(
      `SELECT f.name, f.province, f.regency_or_city, f.capacity_summary, f.operating_status, f.verification_status
       FROM facilities f WHERE f.company_id = ? AND f.archived_at IS NULL LIMIT 10`
    )
    .all(id);
  const capex = db
    .prepare('SELECT project_name, project_stage, estimated_value_usd, verification_status FROM capex_projects WHERE company_id = ? LIMIT 5')
    .all(id);
  const opex = db
    .prepare('SELECT need_title, need_category, recurrence, verification_status FROM opex_needs WHERE company_id = ? LIMIT 5')
    .all(id);
  const opps = db
    .prepare('SELECT title, opportunity_stage, estimated_value_usd, verification_status FROM opportunities WHERE company_id = ? LIMIT 5')
    .all(id);
  const crmAccount = db
    .prepare('SELECT relationship_status, account_tier, health_status, next_follow_up_date FROM crm_accounts WHERE company_id = ?')
    .get(id);
  const crmContacts = (
    db.prepare('SELECT COUNT(*) AS cnt FROM crm_contacts WHERE company_id = ?').get(id) as { cnt: number }
  ).cnt;
  const crmActivities = (
    db.prepare('SELECT COUNT(*) AS cnt FROM crm_activities WHERE company_id = ?').get(id) as { cnt: number }
  ).cnt;
  const sourcesCount = (
    db
      .prepare("SELECT COUNT(*) AS cnt FROM entity_source_links WHERE entity_type = 'company' AND entity_id = ?")
      .get(id) as { cnt: number }
  ).cnt;

  return {
    public_market_intelligence: {
      ...company,
      facilities,
      capex_projects: capex,
      opex_needs: opex,
      research_sources_count: sourcesCount,
    },
    tenant_private_crm: {
      account: crmAccount || null,
      contacts_count: crmContacts,
      activities_count: crmActivities,
      opportunities: opps,
    },
  };
}

function listFacilitiesTool(args: Record<string, unknown>) {
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  const province = typeof args.province === 'string' ? args.province.trim() : '';
  const status = typeof args.operating_status === 'string' ? args.operating_status.trim() : '';
  const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 15);

  let sql = `
    SELECT f.id, f.company_id, c.common_name AS company_name, f.name AS facility_name,
           f.province, f.regency_or_city AS city, f.capacity_summary, f.operating_status,
           f.verification_status, f.latitude, f.longitude
    FROM facilities f
    JOIN companies c ON c.id = f.company_id
    WHERE f.archived_at IS NULL AND c.archived_at IS NULL
  `;
  const params: Array<string | number> = [];
  if (query) {
    sql += ` AND (LOWER(f.name) LIKE ? OR LOWER(c.common_name) LIKE ? OR LOWER(COALESCE(f.main_products, '')) LIKE ? OR LOWER(COALESCE(f.process_technology, '')) LIKE ?)`;
    const pat = `%${query.toLowerCase()}%`;
    params.push(pat, pat, pat, pat);
  }
  if (province) {
    sql += ` AND LOWER(f.province) LIKE ?`;
    params.push(`%${province.toLowerCase()}%`);
  }
  if (status) {
    sql += ` AND f.operating_status = ?`;
    params.push(status);
  }
  sql += ` ORDER BY f.name ASC LIMIT ?`;
  params.push(limit);

  const rows = db.prepare(sql).all(...params);
  return { count: rows.length, facilities: rows };
}

function listCrmRecordsTool(args: Record<string, unknown>) {
  const relStatus = typeof args.relationship_status === 'string' ? args.relationship_status.trim() : '';
  const includeActivities = args.include_activities !== false;
  const today = new Date().toISOString().slice(0, 10);

  let accSql = `
    SELECT ca.company_id, c.common_name AS company_name, ca.relationship_status,
           ca.account_tier, ca.health_status, ca.next_follow_up_date
    FROM crm_accounts ca
    JOIN companies c ON c.id = ca.company_id
    WHERE c.archived_at IS NULL
  `;
  const accParams: string[] = [];
  if (relStatus && VALID_REL_STATUS.has(relStatus)) {
    accSql += ` AND ca.relationship_status = ?`;
    accParams.push(relStatus);
  }
  accSql += ` ORDER BY ca.updated_at DESC LIMIT 15`;
  const accounts = db.prepare(accSql).all(...accParams);

  const activities = includeActivities
    ? db
        .prepare(
          `SELECT a.id, a.company_id, c.common_name AS company_name, a.activity_type,
                  a.subject, a.activity_date, a.due_date, a.status
           FROM crm_activities a
           JOIN companies c ON c.id = a.company_id
           ORDER BY a.activity_date DESC LIMIT 10`
        )
        .all()
    : [];

  const overdue = (
    db
      .prepare("SELECT COUNT(*) AS cnt FROM crm_activities WHERE status = 'Open' AND due_date IS NOT NULL AND due_date < ?")
      .get(today) as { cnt: number }
  ).cnt;

  return {
    provenance: 'Tenant-Private CRM Records',
    accounts,
    recent_activities: activities,
    overdue_follow_ups_count: overdue,
  };
}

const ASSISTANT_TOOLS = [
  {
    type: 'function' as const,
    name: 'get_workspace_summary',
    description:
      'Retrieve live counts across the public industrial database (companies, facilities, EPC contractors, verification breakdown, CAPEX/OPEX/opportunities) and tenant-private CRM (customers, prospects, contacts, open activities).',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'search_companies',
    description:
      'Search companies in the Indonesian industrial Company Master database by keyword, market category code (MKT-01 to MKT-06), province, or verification status.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword matching name, commodity, or overview.' },
        market_code: {
          type: 'string',
          description: 'Optional market code: MKT-01..MKT-06.',
        },
        province: { type: 'string', description: 'Optional Indonesian province filter.' },
        verification_status: {
          type: 'string',
          description: 'Optional status: Verified, Indicated, To Verify, Outdated, Conflicting.',
        },
        limit: { type: 'number', description: 'Max records to return (1-15).' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_company_brief',
    description:
      'Get a combined public market intelligence and tenant-private CRM summary for a specific company by ID or name.',
    parameters: {
      type: 'object',
      properties: {
        company_id: { type: 'string', description: 'Exact company ID if known.' },
        company_name: { type: 'string', description: 'Company name search string.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'list_facilities',
    description: 'Search industrial plants and facilities by keyword, province, or operating status.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword matching facility name, company, product, or process.' },
        province: { type: 'string', description: 'Indonesian province.' },
        operating_status: { type: 'string', description: 'Operating status such as Active or Under Construction.' },
        limit: { type: 'number', description: 'Max records (1-15).' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'list_crm_records',
    description: 'Read tenant-private CRM accounts, recent sales activities, and overdue follow-up count.',
    parameters: {
      type: 'object',
      properties: {
        relationship_status: {
          type: 'string',
          description: 'Optional filter: Customer, Prospect, Partner, or Inactive.',
        },
        include_activities: {
          type: 'boolean',
          description: 'Whether to include recent sales activities.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_crm_alerts_and_advice',
    description:
      'Retrieve live CRM alarms, overdue/upcoming follow-ups, At Risk accounts, stalled or unfollowed sales pipeline opportunities, and EPC BD opportunity closing reminders & next actions.',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Optional filter: follow_up, pipeline, opportunity, or account.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'send_map_command',
    description:
      'Send a filter, focus, or reset command to the 2D Interactive Indonesia Map so the user can visually inspect matching companies or facilities.',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description: 'Command type: filter, focus, or reset.',
        },
        label: {
          type: 'string',
          description: 'Short plain-English button label explaining what this map view shows.',
        },
        search: { type: 'string', description: 'Optional map search text.' },
        market_code: { type: 'string', description: 'Optional MKT-01..MKT-06 code.' },
        province: { type: 'string', description: 'Optional province name.' },
        verification_status: { type: 'string', description: 'Optional verification status filter.' },
        crm_filter: { type: 'string', description: 'Optional CRM filter: Customer, Prospect, Partner.' },
        capex_only: { type: 'boolean', description: 'Show only locations with CAPEX projects.' },
        company_id: { type: 'string', description: 'Exact company ID to zoom/focus on when type=focus.' },
      },
      required: ['type', 'label'],
    },
  },
  {
    type: 'function' as const,
    name: 'propose_crm_action',
    description:
      'Propose a tenant-private CRM mutation for explicit human approval. NEVER claims the record is already saved—the user must click Approve & Save.',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          description:
            'One of: classify_account, create_activity, create_contact, complete_activity, update_account_follow_up.',
        },
        company_id: { type: 'string', description: 'Exact company ID from the database.' },
        company_name: { type: 'string', description: 'Company common name for display.' },
        summary: {
          type: 'string',
          description: 'Clear 1-line summary of the proposed change for the user to approve.',
        },
        relationship_status: {
          type: 'string',
          description: 'For classify_account: Customer, Prospect, Partner, or Inactive.',
        },
        activity_id: {
          type: 'string',
          description: 'For complete_activity: exact crm_activities ID to mark Completed.',
        },
        activity_type: {
          type: 'string',
          description: 'For create_activity: Call, Email, Meeting, Site Visit, Proposal Sent, Note, or Follow-up.',
        },
        subject: { type: 'string', description: 'For create_activity: short action subject.' },
        due_date: { type: 'string', description: 'Optional YYYY-MM-DD due date for create_activity or update_account_follow_up.' },
        health_status: { type: 'string', description: 'Optional for update_account_follow_up: Strong, Neutral, or At Risk.' },
        notes: { type: 'string', description: 'Optional notes.' },
        full_name: { type: 'string', description: 'For create_contact: stakeholder name.' },
        job_title: { type: 'string', description: 'For create_contact: stakeholder title.' },
        email: { type: 'string', description: 'For create_contact: email address.' },
        role_in_deal: { type: 'string', description: 'For create_contact: role in deal.' },
      },
      required: ['kind', 'company_id', 'company_name', 'summary'],
    },
  },
];

function resolveMarketIdByCode(code?: string): string | undefined {
  if (!code) return undefined;
  const row = db
    .prepare('SELECT id FROM market_categories WHERE UPPER(code) = ? LIMIT 1')
    .get(code.trim().toUpperCase()) as { id: string } | undefined;
  return row?.id;
}

export function registerAssistantRoutes(app: Express, writeAuditLog: AuditWriter) {
  // Real-time CRM alarms, reminders, and coaching suggestions
  app.get('/api/v1/assistant/crm-alerts', requireAuth(READ_ROLES), (req: AuthedRequest, res) => {
    const result = buildCrmAlerts(req.user?.id);
    res.json(result);
  });

  app.post('/api/v1/assistant/crm-alerts/state', requireAuth(READ_ROLES), (req: AuthedRequest, res) => {
    const body = req.body as { alert_key?: unknown; state?: unknown; snooze_days?: unknown };
    const alertKey = typeof body.alert_key === 'string' ? body.alert_key.trim() : '';
    const state = typeof body.state === 'string' ? body.state : '';
    if (!alertKey || alertKey.length > 200 || !['snoozed', 'dismissed', 'active'].includes(state)) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'Valid alert_key and state are required.' },
      });
      return;
    }

    if (state === 'active') {
      db.prepare('DELETE FROM crm_alert_states WHERE alert_key = ? AND user_id = ?').run(
        alertKey,
        req.user!.id
      );
    } else if (state === 'snoozed') {
      const days = Math.min(Math.max(Number(body.snooze_days) || 1, 1), 30);
      const until = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
      db.prepare(
        `INSERT INTO crm_alert_states (alert_key, user_id, state, snooze_until, updated_at)
         VALUES (?, ?, 'snoozed', ?, datetime('now'))
         ON CONFLICT(alert_key, user_id) DO UPDATE SET state = 'snoozed', snooze_until = excluded.snooze_until, updated_at = datetime('now')`
      ).run(alertKey, req.user!.id, until);
    } else {
      db.prepare(
        `INSERT INTO crm_alert_states (alert_key, user_id, state, snooze_until, updated_at)
         VALUES (?, ?, 'dismissed', NULL, datetime('now'))
         ON CONFLICT(alert_key, user_id) DO UPDATE SET state = 'dismissed', snooze_until = NULL, updated_at = datetime('now')`
      ).run(alertKey, req.user!.id);
    }

    res.json({ ok: true });
  });

  app.post('/api/v1/assistant/chat', requireAuth(READ_ROLES), async (req: AuthedRequest, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: {
          code: 'GEMINI_NOT_CONFIGURED',
          message:
            'The AI Business Assistant is not configured yet. Please set GEMINI_API_KEY in Settings > Secrets.',
        },
      });
      return;
    }

    const body = req.body as {
      message?: unknown;
      history?: Array<{ role?: string; text?: string }>;
      context?: { activeRoute?: string; selectedCompanyId?: string; selectedCompanyName?: string };
    };
    const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
    if (!userMessage || userMessage.length > 2000) {
      res.status(422).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Please enter a message between 1 and 2000 characters.',
        },
      });
      return;
    }

    const contextLines: string[] = [
      `Current user role: ${req.user?.role || 'viewer'}`,
      `Active workspace page: ${typeof body.context?.activeRoute === 'string' ? body.context.activeRoute : 'explore-map'}`,
    ];
    if (body.context?.selectedCompanyId) {
      contextLines.push(
        `Currently selected map company: ${String(body.context.selectedCompanyName || '')} (id: ${String(body.context.selectedCompanyId)})`
      );
    }

    const safeHistory = Array.isArray(body.history)
      ? body.history
          .slice(-6)
          .filter(
            (h) =>
              h &&
              (h.role === 'user' || h.role === 'assistant') &&
              typeof h.text === 'string' &&
              h.text.trim()
          )
          .map((h) => ({
            type: h.role === 'user' ? ('user_input' as const) : ('model_output' as const),
            content: [{ type: 'text' as const, text: String(h.text).slice(0, 1200) }],
          }))
      : [];

    const todayIso = new Date().toISOString().slice(0, 10);
    const systemInstruction = `You are the single Global AI Business Assistant for Indonesia Market Intelligence (PT. Inovasi Teknik Asia).
Today's date is ${todayIso}.
You help internal users analyze Indonesian industrial markets, facilities, EPC contractors, and proactively manage CRM (reminders, alarms, advice for pipeline, opportunities, and follow-ups).

STRICT GOVERNANCE & PROVENANCE RULES:
1. Always ground factual claims about companies, counts, facilities, CAPEX/OPEX, pipeline, opportunities, or CRM records in the live tools provided—never invent records or dollar values.
2. When asked about reminders, alarms, follow-ups, pipeline risks, priorities, or CRM advice, always call get_crm_alerts_and_advice first to surface real overdue items, At Risk accounts, stalled/unfollowed opportunities, and EPC closing deadlines.
3. Clearly label provenance whenever relevant:
   - Verified (cross-checked primary filing / reviewer sign-off)
   - Public-Source (Indicated / To Verify public data)
   - Tenant-Private CRM (internal accounts, contacts, activities)
   - AI-Generated Suggestion (drafts/advice requiring human verification)
4. When the user wants to find, highlight, filter, or view locations on the map, call send_map_command in addition to giving a concise summary.
5. When the user asks to classify an account, log an activity/follow-up, complete an activity, update account follow-up/health, or add a contact, call propose_crm_action—NEVER say it has already been saved; tell the user to click "Approve & Save" on the confirmation card.
6. Give concrete, prioritized advice (Prioritas 1, 2, 3) with ready-to-use follow-up tips when helpful. Keep replies concise, direct, executive-friendly, and formatted with short bullet points. Match the user's language (Bahasa Indonesia or English).

Live Workspace Context:
${contextLines.join('\n')}`;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const mapCommands: AssistantMapCommand[] = [];
    const pendingActions: AssistantPendingAction[] = [];

    try {
      const conversationInput: Array<Record<string, unknown>> = [
        ...safeHistory,
        { type: 'user_input', content: [{ type: 'text', text: userMessage }] },
      ];

      let interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: conversationInput as never,
        tools: ASSISTANT_TOOLS,
        store: false,
      });

      const maxToolRounds = 4;
      for (let round = 0; round < maxToolRounds; round++) {
        const calls = (interaction.steps ?? []).filter(
          (step): step is Extract<typeof step, { type: 'function_call' }> =>
            step.type === 'function_call'
        );
        if (calls.length === 0) break;

        const resultSteps = calls.map((call) => {
          const args = (call.arguments || {}) as Record<string, unknown>;
          let output: unknown = { error: `Unknown tool: ${call.name}` };

          if (call.name === 'get_workspace_summary') {
            output = getWorkspaceSummaryTool();
          } else if (call.name === 'search_companies') {
            output = searchCompaniesTool(args);
          } else if (call.name === 'get_company_brief') {
            output = getCompanyBriefTool(args);
          } else if (call.name === 'list_facilities') {
            output = listFacilitiesTool(args);
          } else if (call.name === 'list_crm_records') {
            output = listCrmRecordsTool(args);
          } else if (call.name === 'get_crm_alerts_and_advice') {
            const alertRes = buildCrmAlerts(req.user?.id);
            const catFilter = typeof args.category === 'string' ? args.category.trim() : '';
            const filtered = catFilter
              ? alertRes.alerts.filter((a) => a.category === catFilter)
              : alertRes.alerts;
            output = {
              today: todayIso,
              summary: alertRes.summary,
              alerts: filtered.slice(0, 20),
            };
          } else if (call.name === 'send_map_command') {
            const cmdType =
              args.type === 'focus' || args.type === 'reset' ? args.type : 'filter';
            const marketCatId =
              typeof args.market_code === 'string'
                ? resolveMarketIdByCode(args.market_code)
                : undefined;
            const cmd: AssistantMapCommand = {
              type: cmdType,
              label:
                typeof args.label === 'string' && args.label.trim()
                  ? args.label.trim().slice(0, 80)
                  : 'Apply on Explore Map',
              search: typeof args.search === 'string' ? args.search.trim() : undefined,
              market_category_id: marketCatId,
              province: typeof args.province === 'string' ? args.province.trim() : undefined,
              verification_status:
                typeof args.verification_status === 'string'
                  ? args.verification_status.trim()
                  : undefined,
              crm_filter:
                typeof args.crm_filter === 'string' ? args.crm_filter.trim() : undefined,
              capex_only: typeof args.capex_only === 'boolean' ? args.capex_only : undefined,
              company_id:
                typeof args.company_id === 'string' ? args.company_id.trim() : undefined,
            };
            mapCommands.push(cmd);
            output = { queued: true, command: cmd };
          } else if (call.name === 'propose_crm_action') {
            const kind = args.kind;
            const companyId = typeof args.company_id === 'string' ? args.company_id.trim() : '';
            const exists = db
              .prepare('SELECT id, common_name FROM companies WHERE id = ? AND archived_at IS NULL')
              .get(companyId) as { id: string; common_name: string } | undefined;

            if (!exists) {
              output = {
                error: 'Cannot propose CRM action: company_id does not exist. Look up the exact company_id first using search_companies or get_company_brief.',
              };
            } else if (
              kind === 'classify_account' ||
              kind === 'create_activity' ||
              kind === 'create_contact' ||
              kind === 'complete_activity' ||
              kind === 'update_account_follow_up'
            ) {
              const action: AssistantPendingAction = {
                id: crypto.randomUUID(),
                kind,
                company_id: exists.id,
                company_name: exists.common_name,
                summary:
                  typeof args.summary === 'string' && args.summary.trim()
                    ? args.summary.trim().slice(0, 200)
                    : `Proposed ${kind.replace(/_/g, ' ')} for ${exists.common_name}`,
                payload: {
                  relationship_status:
                    typeof args.relationship_status === 'string' ? args.relationship_status : null,
                  activity_id: typeof args.activity_id === 'string' ? args.activity_id : null,
                  activity_type:
                    typeof args.activity_type === 'string' ? args.activity_type : null,
                  subject: typeof args.subject === 'string' ? args.subject : null,
                  due_date: typeof args.due_date === 'string' ? args.due_date : null,
                  health_status:
                    typeof args.health_status === 'string' ? args.health_status : null,
                  notes: typeof args.notes === 'string' ? args.notes : null,
                  full_name: typeof args.full_name === 'string' ? args.full_name : null,
                  job_title: typeof args.job_title === 'string' ? args.job_title : null,
                  email: typeof args.email === 'string' ? args.email : null,
                  role_in_deal:
                    typeof args.role_in_deal === 'string' ? args.role_in_deal : null,
                },
              };
              pendingActions.push(action);
              output = {
                status: 'awaiting_human_approval',
                note: 'Action was NOT saved yet. Tell the user to review and click Approve & Save.',
                action,
              };
            } else {
              output = { error: `Unsupported action kind: ${String(kind)}` };
            }
          }

          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(output),
          };
        });

        conversationInput.push(...(interaction.steps ?? []), ...resultSteps);

        interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: systemInstruction,
          input: conversationInput as never,
          tools: ASSISTANT_TOOLS,
          store: false,
        });
      }

      const replyText =
        interaction.output_text?.trim() ||
        'I reviewed your workspace data. See the actions or map view below.';

      res.json({
        reply: replyText,
        map_commands: mapCommands,
        pending_actions: pendingActions,
        provenance_note:
          'AI-generated response grounded in live workspace records. Verify before external use.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI assistant.';
      res.status(502).json({
        error: {
          code: 'ASSISTANT_UPSTREAM_ERROR',
          message: msg.includes('API_KEY') || msg.includes('403')
            ? 'Please check your GEMINI_API_KEY configuration in Settings > Secrets.'
            : `Assistant request failed: ${msg}`,
        },
      });
    }
  });

  // Explicit human-in-the-loop execution for approved AI CRM proposals
  app.post(
    '/api/v1/assistant/execute-action',
    requireAuth(CRM_WRITE_ROLES),
    (req: AuthedRequest, res) => {
      const body = req.body as Partial<AssistantPendingAction>;
      const kind = body.kind;
      const companyId = typeof body.company_id === 'string' ? body.company_id.trim() : '';
      const payload = (body.payload || {}) as Record<string, unknown>;

      const company = db
        .prepare('SELECT id, common_name FROM companies WHERE id = ? AND archived_at IS NULL')
        .get(companyId) as { id: string; common_name: string } | undefined;
      if (!company) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Company not found.' } });
        return;
      }

      if (kind === 'classify_account') {
        const status = typeof payload.relationship_status === 'string' ? payload.relationship_status : '';
        if (!VALID_REL_STATUS.has(status)) {
          res.status(422).json({
            error: { code: 'VALIDATION_ERROR', message: 'Invalid relationship_status.' },
          });
          return;
        }
        const existing = db
          .prepare('SELECT id FROM crm_accounts WHERE company_id = ?')
          .get(company.id) as { id: string } | undefined;
        const notes = typeof payload.notes === 'string' ? payload.notes.trim() || null : null;

        if (existing) {
          db.prepare(
            `UPDATE crm_accounts
             SET relationship_status = ?, private_notes = COALESCE(?, private_notes), updated_at = datetime('now')
             WHERE company_id = ?`
          ).run(status, notes, company.id);
        } else {
          db.prepare(
            `INSERT INTO crm_accounts (id, company_id, relationship_status, account_tier, health_status, owner_user_id, private_notes)
             VALUES (?, ?, ?, 'Standard', 'Neutral', ?, ?)`
          ).run(crypto.randomUUID(), company.id, status, req.user!.id, notes);
        }

        writeAuditLog({
          actorUserId: req.user!.id,
          action: 'ASSISTANT_APPROVED_CLASSIFY_ACCOUNT',
          schemaName: 'crm',
          tableName: 'crm_accounts',
          recordId: company.id,
          newValues: { relationship_status: status, notes },
        });
        res.status(200).json({ ok: true, message: `${company.common_name} classified as ${status}.` });
        return;
      }

      if (kind === 'create_activity') {
        const subject = typeof payload.subject === 'string' ? payload.subject.trim() : '';
        const actType =
          typeof payload.activity_type === 'string' && VALID_ACTIVITY_TYPES.has(payload.activity_type)
            ? payload.activity_type
            : 'Follow-up';
        if (!subject) {
          res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Activity subject is required.' } });
          return;
        }
        const id = crypto.randomUUID();
        const today = new Date().toISOString().slice(0, 10);
        const dueDate =
          typeof payload.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.due_date)
            ? payload.due_date
            : null;
        const notes = typeof payload.notes === 'string' ? payload.notes.trim() || null : null;

        db.prepare(
          `INSERT INTO crm_activities (id, company_id, activity_type, subject, summary, activity_date, due_date, status, owner_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Open', ?)`
        ).run(id, company.id, actType, subject.slice(0, 240), notes, today, dueDate, req.user!.id);

        writeAuditLog({
          actorUserId: req.user!.id,
          action: 'ASSISTANT_APPROVED_CREATE_ACTIVITY',
          schemaName: 'crm',
          tableName: 'crm_activities',
          recordId: id,
          newValues: { company_id: company.id, activity_type: actType, subject, due_date: dueDate },
        });
        res.status(201).json({ ok: true, message: `Logged ${actType} for ${company.common_name}.` });
        return;
      }

      if (kind === 'create_contact') {
        const fullName = typeof payload.full_name === 'string' ? payload.full_name.trim() : '';
        if (!fullName) {
          res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Contact full_name is required.' } });
          return;
        }
        const id = crypto.randomUUID();
        const jobTitle = typeof payload.job_title === 'string' ? payload.job_title.trim() || null : null;
        const email = typeof payload.email === 'string' ? payload.email.trim() || null : null;
        const roleInDeal =
          typeof payload.role_in_deal === 'string' && VALID_DEAL_ROLES.has(payload.role_in_deal)
            ? payload.role_in_deal
            : 'Stakeholder';

        db.prepare(
          `INSERT INTO crm_contacts (id, company_id, full_name, job_title, email, role_in_deal, owner_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(id, company.id, fullName.slice(0, 160), jobTitle, email, roleInDeal, req.user!.id);

        writeAuditLog({
          actorUserId: req.user!.id,
          action: 'ASSISTANT_APPROVED_CREATE_CONTACT',
          schemaName: 'crm',
          tableName: 'crm_contacts',
          recordId: id,
          newValues: { company_id: company.id, full_name: fullName, job_title: jobTitle },
        });
        res.status(201).json({ ok: true, message: `Added contact ${fullName} under ${company.common_name}.` });
        return;
      }

      if (kind === 'complete_activity') {
        const activityId = typeof payload.activity_id === 'string' ? payload.activity_id.trim() : '';
        if (!activityId) {
          res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'activity_id is required.' } });
          return;
        }
        const existing = db
          .prepare('SELECT id, subject FROM crm_activities WHERE id = ? AND company_id = ?')
          .get(activityId, company.id) as { id: string; subject: string } | undefined;
        if (!existing) {
          res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Activity not found.' } });
          return;
        }
        db.prepare("UPDATE crm_activities SET status = 'Completed', updated_at = datetime('now') WHERE id = ?").run(
          activityId
        );
        writeAuditLog({
          actorUserId: req.user!.id,
          action: 'ASSISTANT_APPROVED_COMPLETE_ACTIVITY',
          schemaName: 'crm',
          tableName: 'crm_activities',
          recordId: activityId,
          newValues: { status: 'Completed' },
        });
        res.status(200).json({ ok: true, message: `Marked "${existing.subject}" as Completed.` });
        return;
      }

      if (kind === 'update_account_follow_up') {
        const dueDate =
          typeof payload.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.due_date)
            ? payload.due_date
            : null;
        const health =
          typeof payload.health_status === 'string' && VALID_HEALTH_STATUS.has(payload.health_status)
            ? payload.health_status
            : null;
        const existing = db
          .prepare('SELECT id FROM crm_accounts WHERE company_id = ?')
          .get(company.id) as { id: string } | undefined;
        if (existing) {
          db.prepare(
            `UPDATE crm_accounts
             SET next_follow_up_date = COALESCE(?, next_follow_up_date),
                 health_status = COALESCE(?, health_status),
                 updated_at = datetime('now')
             WHERE company_id = ?`
          ).run(dueDate, health, company.id);
        } else {
          db.prepare(
            `INSERT INTO crm_accounts (id, company_id, relationship_status, account_tier, health_status, owner_user_id, next_follow_up_date)
             VALUES (?, ?, 'Prospect', 'Standard', ?, ?, ?)`
          ).run(crypto.randomUUID(), company.id, health || 'Neutral', req.user!.id, dueDate);
        }
        writeAuditLog({
          actorUserId: req.user!.id,
          action: 'ASSISTANT_APPROVED_UPDATE_FOLLOW_UP',
          schemaName: 'crm',
          tableName: 'crm_accounts',
          recordId: company.id,
          newValues: { next_follow_up_date: dueDate, health_status: health },
        });
        res.status(200).json({ ok: true, message: `Updated follow-up schedule for ${company.common_name}.` });
        return;
      }

      res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Unsupported action kind.' } });
    }
  );
}
