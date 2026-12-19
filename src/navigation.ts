import type { UserRole } from './api';

export type NavRouteId =
  | 'explore-map'
  | 'crm-dashboard'
  | 'companies'
  | 'customers'
  | 'prospects'
  | 'contacts'
  | 'sales-pipeline'
  | 'opportunities'
  | 'activities'
  | 'industry-intelligence'
  | 'market-analysis'
  | 'investment-expansion'
  | 'company-relationships'
  | 'reports-analytics'
  | 'settings'
  | 'user-management';

export interface NavItemDef {
  id: NavRouteId;
  label: string;
  group: NavGroupId;
  adminOnly?: boolean;
}

export type NavGroupId = 'workspace' | 'crm' | 'intelligence' | 'administration';

export interface NavGroupDef {
  id: NavGroupId;
  label: string;
  items: NavItemDef[];
}

export const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      { id: 'explore-map', label: 'Explore Map', group: 'workspace' },
      { id: 'crm-dashboard', label: 'CRM Dashboard', group: 'workspace' },
    ],
  },
  {
    id: 'crm',
    label: 'CRM Management',
    items: [
      { id: 'companies', label: 'Companies', group: 'crm' },
      { id: 'customers', label: 'Customers', group: 'crm' },
      { id: 'prospects', label: 'Prospects', group: 'crm' },
      { id: 'contacts', label: 'Contacts', group: 'crm' },
      { id: 'sales-pipeline', label: 'Sales Pipeline', group: 'crm' },
      { id: 'opportunities', label: 'Opportunities', group: 'crm' },
      { id: 'activities', label: 'Activities & Follow-ups', group: 'crm' },
    ],
  },
  {
    id: 'intelligence',
    label: 'Market Intelligence',
    items: [
      { id: 'industry-intelligence', label: 'Industry Intelligence', group: 'intelligence' },
      { id: 'market-analysis', label: 'Market Analysis', group: 'intelligence' },
      { id: 'investment-expansion', label: 'Investment & Expansion', group: 'intelligence' },
      { id: 'company-relationships', label: 'Company Relationships', group: 'intelligence' },
      { id: 'reports-analytics', label: 'Reports & Analytics', group: 'intelligence' },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    items: [
      { id: 'settings', label: 'Settings', group: 'administration' },
      { id: 'user-management', label: 'User Management', group: 'administration', adminOnly: true },
    ],
  },
];

export function getVisibleNavGroups(role: UserRole): NavGroupDef[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.adminOnly || role === 'admin'),
  })).filter((group) => group.items.length > 0);
}

export function findNavMeta(id: NavRouteId): { groupLabel: string; itemLabel: string } {
  for (const group of NAV_GROUPS) {
    const found = group.items.find((item) => item.id === id);
    if (found) {
      return { groupLabel: group.label, itemLabel: found.label };
    }
  }
  return { groupLabel: 'Workspace', itemLabel: 'Explore Map' };
}

export function formatRoleLabel(role: UserRole): string {
  const map: Record<UserRole, string> = {
    admin: 'Administrator',
    lead_researcher: 'Lead Researcher',
    researcher: 'Researcher',
    reviewer: 'Reviewer',
    sales_manager: 'Sales Manager',
    viewer: 'Viewer',
  };
  return map[role] || role;
}
