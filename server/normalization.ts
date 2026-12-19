export function normalizeCompanyName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(pt|cv|ud|pd|perum|persero|tbk|ltd|limited|inc|corp|corporation|co|gmbh|llc)\b/g, ' ')
    .replace(/[().,/'"&-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface CompanyCompletenessResult {
  score: number;
  missingFields: string[];
}

export function calculateCompanyCompleteness(company: {
  legal_name?: string | null;
  common_name?: string | null;
  corporate_group_name?: string | null;
  ownership_type?: string | null;
  country_of_origin?: string | null;
  business_classification?: string | null;
  main_commodities?: string | null;
  headquarters_province?: string | null;
  website_url?: string | null;
  overview_summary?: string | null;
  has_market_link?: boolean;
  has_source?: boolean;
}): CompanyCompletenessResult {
  const checks: Array<[string, boolean]> = [
    ['Official Name', Boolean(company.legal_name)],
    ['Common Name', Boolean(company.common_name)],
    ['Corporate Group', Boolean(company.corporate_group_name)],
    ['Ownership Structure', Boolean(company.ownership_type)],
    ['Country of Origin', Boolean(company.country_of_origin)],
    ['Business Classification', Boolean(company.business_classification)],
    ['Main Commodities', Boolean(company.main_commodities)],
    ['Headquarters Province', Boolean(company.headquarters_province)],
    ['Official Website', Boolean(company.website_url)],
    ['Company Profile', Boolean(company.overview_summary)],
    ['Market Category Link', Boolean(company.has_market_link)],
    ['Source Traceability', Boolean(company.has_source)],
  ];

  const missingFields = checks.filter(([, present]) => !present).map(([label]) => label);
  const score = Math.round(((checks.length - missingFields.length) / checks.length) * 100);
  return { score, missingFields };
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    const next = csvText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((header, idx) => {
      obj[header] = vals[idx] ?? '';
    });
    return obj;
  });
}
