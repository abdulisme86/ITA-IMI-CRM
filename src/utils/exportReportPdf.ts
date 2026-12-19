import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CapexProjectRecord,
  CrmSummary,
  DashboardMetrics,
  EpcDashboardMetrics,
  FacilityRecord,
  OpexNeedRecord,
  OpportunityRecord,
  WorkspaceUser,
} from '../api';

export type ReportScope = 'full' | 'market' | 'crm';

export interface SummaryReportPdfInput {
  scope: ReportScope;
  user: WorkspaceUser;
  metrics: DashboardMetrics | null;
  epcMetrics: EpcDashboardMetrics | null;
  crmSummary: CrmSummary | null;
  facilities: FacilityRecord[];
  capex: CapexProjectRecord[];
  opex: OpexNeedRecord[];
  opportunities: OpportunityRecord[];
  sourcesCount: number;
  aiNarrative?: string | null;
}

async function loadLogoAsDataUrl(src: string): Promise<string | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportSummaryReportPdf(input: SummaryReportPdfInput): Promise<string> {
  const {
    scope,
    user,
    metrics,
    epcMetrics,
    crmSummary,
    facilities,
    capex,
    opex,
    opportunities,
    sourcesCount,
    aiNarrative,
  } = input;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const today = new Date().toISOString().slice(0, 10);

  const scopeLabel =
    scope === 'market'
      ? 'Market Intelligence Scope (Public Records)'
      : scope === 'crm'
        ? 'CRM & Commercial Pipeline Scope (Tenant-Private)'
        : 'Full Executive Scope (Market Intelligence + Tenant-Private CRM)';

  const logoDataUrl = await loadLogoAsDataUrl('/assets/aistudio/PhotoRoom-20261104_150244_c3b34f32.png');

  // Header band (Corporate Green - emerald-900)
  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, pageWidth, 38, 'F');

  let textX = margin;
  if (logoDataUrl) {
    // White square chip so the crisp black logo stays legible on dark green header
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, 8, 22, 22, 2, 2, 'F');
    doc.addImage(logoDataUrl, 'PNG', margin + 2.5, 10.5, 17, 17);
    textX = margin + 27;
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('Indonesia Market Intelligence', textX, 14.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(209, 250, 229); // emerald-100
  doc.text('PT. Inovasi Teknik Asia  ·  Executive Summary & Analysis Report', textX, 20.5);

  doc.setFontSize(8);
  doc.setTextColor(167, 243, 208); // emerald-200
  doc.text(`Generated: ${today}   |   Prepared by: ${user.full_name}`, textX, 26.5);
  doc.text(`(${user.email})`, textX, 31);

  let y = 45;

  // Scope bar
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(margin, y, contentWidth, 9, 1.5, 1.5, 'FD');
  doc.setTextColor(6, 78, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`Scope: ${scopeLabel}`, margin + 3, y + 5.7);
  y += 14;

  // Executive KPI cards
  const mappedFacilities = facilities.filter((f) => f.latitude != null && f.longitude != null).length;
  const totalPipelineUsd = opportunities.reduce(
    (sum, opp) => sum + (Number(opp.estimated_value_usd) || 0),
    0
  );

  const kpis =
    scope === 'crm'
      ? [
          { label: 'Customers', value: String(crmSummary?.customers ?? 0), sub: `${crmSummary?.partners ?? 0} partners` },
          { label: 'Prospects', value: String(crmSummary?.prospects ?? 0), sub: 'tagged accounts' },
          { label: 'Contacts', value: String(crmSummary?.contacts ?? 0), sub: `${crmSummary?.documents ?? 0} docs` },
          { label: 'Open Follow-ups', value: String(crmSummary?.open_activities ?? 0), sub: `${crmSummary?.overdue_activities ?? 0} overdue` },
          { label: 'Opportunities', value: String(opportunities.length), sub: totalPipelineUsd > 0 ? `$${totalPipelineUsd.toLocaleString()}` : 'No value' },
        ]
      : [
          { label: 'Companies', value: String(metrics?.total_companies ?? 0), sub: `${metrics?.verification_breakdown.Verified ?? 0} verified` },
          { label: 'Mapped Sites', value: String(mappedFacilities), sub: `of ${metrics?.total_facilities ?? facilities.length} total` },
          { label: 'EPC Firms', value: String(epcMetrics?.total_contractors ?? 0), sub: `${epcMetrics?.project_stats.total ?? 0} references` },
          { label: 'Completeness', value: `${metrics?.average_completeness ?? 0}%`, sub: `${sourcesCount} sources` },
          { label: 'Opportunities', value: String(opportunities.length), sub: totalPipelineUsd > 0 ? `$${totalPipelineUsd.toLocaleString()}` : `${capex.length} CAPEX` },
        ];

  const gap = 2.5;
  const cardW = (contentWidth - gap * (kpis.length - 1)) / kpis.length;
  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (cardW + gap);
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(x, y, cardW, 19, 1.5, 1.5, 'FD');

    doc.setTextColor(6, 95, 70);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.text(kpi.label, x + 3, y + 5.2);

    doc.setTextColor(6, 78, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(kpi.value, x + 3, y + 12.2);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.text(kpi.sub, x + 3, y + 16.5);
  });
  y += 26;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage();
      y = 16;
    }
  };

  const addSectionTitle = (title: string, subtitle?: string) => {
    ensureSpace(16);
    doc.setTextColor(6, 78, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(title, margin, y);
    y += 1.5;
    doc.setDrawColor(167, 243, 208);
    doc.line(margin, y, margin + contentWidth, y);
    y += 4;
    if (subtitle) {
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.text(subtitle, margin, y);
      y += 4.5;
    }
  };

  const getLastTableY = (fallback: number) => {
    const withAuto = doc as unknown as { lastAutoTable?: { finalY?: number } };
    return withAuto.lastAutoTable?.finalY ?? fallback;
  };

  // Optional AI Executive Analysis Narrative
  if (aiNarrative && aiNarrative.trim()) {
    addSectionTitle(
      'Executive Analysis Narrative (AI-Generated)',
      'Generated from live workspace database counts — verify before external distribution.'
    );
    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    const cleaned = aiNarrative.replace(/\*\*/g, '').trim();
    const lines = doc.splitTextToSize(cleaned, contentWidth - 4);
    ensureSpace(lines.length * 4 + 8);
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(253, 230, 138);
    const boxH = lines.length * 3.9 + 6;
    doc.roundedRect(margin, y - 1, contentWidth, boxH, 1.5, 1.5, 'FD');
    doc.text(lines, margin + 2.5, y + 3.2);
    y += boxH + 6;
  }

  // MARKET INTELLIGENCE SECTIONS
  if (scope !== 'crm' && metrics) {
    // Section 1: Six Industrial Market Categories
    addSectionTitle(
      '1. Coverage Across Six Core Industrial Sectors',
      'Public-source company master and industrial facility counts grouped by primary sector.'
    );
    const totalCatCos = Math.max(
      1,
      metrics.by_category.reduce((s, c) => s + c.company_count, 0)
    );
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Code', 'Industrial Market Category', 'Companies', 'Facilities', 'Share']],
      body: metrics.by_category.map((cat) => [
        cat.code,
        cat.name,
        String(cat.company_count),
        String(cat.facility_count),
        `${Math.round((cat.company_count / totalCatCos) * 100)}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [6, 78, 59], fontSize: 8, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 253, 244] },
      bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 18, fontStyle: 'bold' },
        2: { halign: 'right', cellWidth: 22 },
        3: { halign: 'right', cellWidth: 22 },
        4: { halign: 'right', cellWidth: 18 },
      },
    });
    y = getLastTableY(y) + 8;

    // Section 2: Verification Breakdown
    addSectionTitle(
      '2. Data Verification & Governance Status',
      `Average completeness: ${metrics.average_completeness}% · Pending human reviews: ${metrics.pending_reviews} · Research sources: ${sourcesCount}`
    );
    const verEntries = Object.entries(metrics.verification_breakdown);
    const verTotal = Math.max(1, verEntries.reduce((s, [, n]) => s + n, 0));
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Verification Status', 'Records', 'Share', 'Governance Meaning']],
      body: verEntries.map(([status, count]) => [
        status,
        String(count),
        `${Math.round((count / verTotal) * 100)}%`,
        status === 'Verified'
          ? 'Cross-checked primary filing or reviewer sign-off'
          : status === 'Indicated'
            ? 'Public disclosure awaiting final confirmation'
            : 'Requires verification against primary source',
      ]),
      theme: 'grid',
      headStyles: { fillColor: [4, 120, 87], fontSize: 8 },
      bodyStyles: { fontSize: 7.6, textColor: [30, 41, 59] },
      columnStyles: {
        1: { halign: 'right', cellWidth: 20 },
        2: { halign: 'right', cellWidth: 18 },
      },
    });
    y = getLastTableY(y) + 8;

    // Section 3: Provincial Footprint
    addSectionTitle(
      '3. Regional & Provincial Industrial Footprint',
      `Top provinces by mapped companies and industrial sites (${metrics.by_province.length} provinces covered).`
    );
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Province', 'Companies', 'Facilities / Sites']],
      body: metrics.by_province.slice(0, 15).map((p) => [
        p.province,
        String(p.company_count),
        String(p.facility_count),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [6, 78, 59], fontSize: 8 },
      alternateRowStyles: { fillColor: [240, 253, 244] },
      bodyStyles: { fontSize: 7.6, textColor: [30, 41, 59] },
      columnStyles: {
        1: { halign: 'right', cellWidth: 28 },
        2: { halign: 'right', cellWidth: 32 },
      },
    });
    y = getLastTableY(y) + 8;

    // Section 4: EPC Contractor Ecosystem
    if (epcMetrics) {
      addSectionTitle(
        '4. EPC & Engineering Contractor Ecosystem',
        `Total profiled EPC contractors: ${epcMetrics.total_contractors} · Project references: ${epcMetrics.project_stats.total}`
      );
      const tierRows = Object.entries(epcMetrics.tier_distribution).map(([tier, cnt]) => [
        tier,
        String(cnt),
        tier === 'Tier A'
          ? 'Major national / international turnkey EPC capability'
          : tier === 'Tier B'
            ? 'Specialized industrial or regional EPC contractor'
            : 'Niche / emerging contractor profile',
      ]);
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Contractor Tier', 'Count', 'Classification']],
        body: tierRows,
        theme: 'grid',
        headStyles: { fillColor: [4, 120, 87], fontSize: 8 },
        bodyStyles: { fontSize: 7.6, textColor: [30, 41, 59] },
        columnStyles: { 1: { halign: 'right', cellWidth: 20 } },
      });
      y = getLastTableY(y) + 8;
    }
  }

  // CRM & COMMERCIAL PIPELINE SECTION
  if (scope !== 'market') {
    const secNum = scope === 'crm' ? '1' : '5';
    addSectionTitle(
      `${secNum}. Tenant-Private CRM & Commercial Pipeline`,
      'Internal relationship metrics strictly separated from public-source market facts.'
    );

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Metric', 'Value', 'Notes']],
      body: [
        ['Customers', String(crmSummary?.customers ?? 0), 'Classified active customer accounts'],
        ['Prospects', String(crmSummary?.prospects ?? 0), 'Qualified target industrial accounts'],
        ['Partners', String(crmSummary?.partners ?? 0), 'Strategic / EPC / partner classifications'],
        ['Stakeholder Contacts', String(crmSummary?.contacts ?? 0), 'Private contacts linked to companies/sites'],
        ['Open Follow-ups', String(crmSummary?.open_activities ?? 0), `${crmSummary?.overdue_activities ?? 0} currently overdue`],
        ['Attached Documents', String(crmSummary?.documents ?? 0), 'Private CRM briefs and reference links'],
        ['CAPEX Projects', String(capex.length), 'Tracked capital expansion disclosures'],
        ['OPEX Needs', String(opex.length), 'Recurring operational / maintenance signals'],
        [
          'Active Opportunities',
          String(opportunities.length),
          totalPipelineUsd > 0 ? `USD ${totalPipelineUsd.toLocaleString()} estimated pipeline` : 'No USD estimate recorded',
        ],
      ],
      theme: 'striped',
      headStyles: { fillColor: [6, 78, 59], fontSize: 8 },
      alternateRowStyles: { fillColor: [240, 253, 244] },
      bodyStyles: { fontSize: 7.6, textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 50, fontStyle: 'bold' },
        1: { halign: 'right', cellWidth: 22 },
      },
    });
    y = getLastTableY(y) + 8;

    if (opportunities.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Opportunity', 'Company', 'Stage', 'Est. Value (USD)', 'Verification']],
        body: opportunities.slice(0, 12).map((o) => [
          o.title,
          o.company_name || '—',
          o.opportunity_stage,
          o.estimated_value_usd ? Number(o.estimated_value_usd).toLocaleString() : '—',
          o.verification_status,
        ]),
        theme: 'grid',
        headStyles: { fillColor: [4, 120, 87], fontSize: 7.8 },
        bodyStyles: { fontSize: 7.4, textColor: [30, 41, 59] },
        columnStyles: { 3: { halign: 'right', cellWidth: 28 } },
      });
      y = getLastTableY(y) + 8;
    }
  }

  // DATA QUALITY WATCHLIST
  if (scope !== 'crm' && metrics && metrics.incomplete_companies.length > 0) {
    addSectionTitle(
      '6. Data Quality Watchlist (Records Requiring Enrichment)',
      'Companies with missing required master intelligence fields.'
    );
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Code', 'Company', 'Score', 'Missing Fields']],
      body: metrics.incomplete_companies.slice(0, 15).map((inc) => [
        inc.company_code || 'CMP',
        inc.common_name,
        `${inc.completeness_score}%`,
        inc.missing_fields.join(', '),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [6, 78, 59], fontSize: 7.8 },
      alternateRowStyles: { fillColor: [240, 253, 244] },
      bodyStyles: { fontSize: 7.3, textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 20 },
        2: { halign: 'right', cellWidth: 16 },
      },
    });
  }

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(167, 243, 208);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    doc.setTextColor(6, 95, 70);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(
      'Indonesia Market Intelligence  |  PT. Inovasi Teknik Asia  ·  Internal Confidential Report',
      margin,
      pageHeight - 6.8
    );
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - margin, pageHeight - 6.8, {
      align: 'right',
    });
  }

  const filename = `ITA-Market-Intelligence-Report-${scope}-${today}.pdf`;
  doc.save(filename);
  return filename;
}
