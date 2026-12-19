import { useState, type ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  ChevronRight,
  Factory,
  FileBarChart2,
  GitBranch,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Map,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import type { WorkspaceUser } from '../api';
import {
  findNavMeta,
  formatRoleLabel,
  getVisibleNavGroups,
  type NavRouteId,
} from '../navigation';

interface AppShellProps {
  user: WorkspaceUser;
  activeRoute: NavRouteId;
  onSelectRoute: (route: NavRouteId) => void;
  onLogout: () => void;
  onRefresh: () => void;
  loading: boolean;
  pendingReviewsCount: number;
  crmAlertCount?: number;
  crmCriticalCount?: number;
  onOpenAlerts?: () => void;
  children: ReactNode;
}

const ROUTE_ICONS: Record<NavRouteId, ReactNode> = {
  'explore-map': <Map className="h-4 w-4 shrink-0" />,
  'crm-dashboard': <LayoutDashboard className="h-4 w-4 shrink-0" />,
  companies: <Building2 className="h-4 w-4 shrink-0" />,
  customers: <UserCheck className="h-4 w-4 shrink-0" />,
  prospects: <UserPlus className="h-4 w-4 shrink-0" />,
  contacts: <Users className="h-4 w-4 shrink-0" />,
  'sales-pipeline': <KanbanSquare className="h-4 w-4 shrink-0" />,
  opportunities: <Briefcase className="h-4 w-4 shrink-0" />,
  activities: <Activity className="h-4 w-4 shrink-0" />,
  'industry-intelligence': <Factory className="h-4 w-4 shrink-0" />,
  'market-analysis': <BarChart3 className="h-4 w-4 shrink-0" />,
  'investment-expansion': <TrendingUp className="h-4 w-4 shrink-0" />,
  'company-relationships': <GitBranch className="h-4 w-4 shrink-0" />,
  'reports-analytics': <FileBarChart2 className="h-4 w-4 shrink-0" />,
  settings: <Settings className="h-4 w-4 shrink-0" />,
  'user-management': <UsersRound className="h-4 w-4 shrink-0" />,
};

export function AppShell({
  user,
  activeRoute,
  onSelectRoute,
  onLogout,
  onRefresh,
  loading,
  pendingReviewsCount,
  crmAlertCount = 0,
  crmCriticalCount = 0,
  onOpenAlerts,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleGroups = getVisibleNavGroups(user.role);
  const { groupLabel, itemLabel } = findNavMeta(activeRoute);

  const handleSelect = (id: NavRouteId) => {
    onSelectRoute(id);
    setMobileOpen(false);
  };

  const renderNavContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col">
      {/* Brand header */}
      <div
        className={`flex h-16 items-center border-b border-slate-200 ${
          isCompact ? 'flex-col justify-center gap-1 px-2 py-2' : 'justify-between gap-2 px-3.5'
        }`}
      >
        {isCompact ? (
          <img
            src="/assets/aistudio/PhotoRoom-20261104_150244_c3b34f32.png"
            alt="PT. Inovasi Teknik Asia"
            className="h-7 w-7 shrink-0 object-contain"
          />
        ) : (
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/assets/aistudio/PhotoRoom-20261104_150244_c3b34f32.png"
              alt="PT. Inovasi Teknik Asia"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0 leading-tight">
              <p className="text-[12px] font-bold tracking-tight text-slate-900 whitespace-nowrap">
                Indonesia Market Intelligence
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 whitespace-nowrap">
                PT. Inovasi Teknik Asia
              </p>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          title={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`hidden shrink-0 rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:inline-flex ${
            isCompact ? 'p-1' : 'p-1.5'
          }`}
        >
          {isCompact ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="inline-flex rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Grouped navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5" aria-label="Main navigation">
        {visibleGroups.map((group) => (
          <div key={group.id}>
            {!isCompact && (
              <p className="mb-1.5 px-2.5 text-[11px] font-semibold text-slate-400">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = activeRoute === item.id;
                const badgeCount = item.id === 'reports-analytics' ? pendingReviewsCount : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    title={isCompact ? item.label : undefined}
                    className={`flex w-full items-center rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      isCompact ? 'justify-center px-2 py-2.5' : 'justify-between px-2.5 py-2'
                    } ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className={`flex items-center gap-2.5 min-w-0 ${isCompact ? '' : 'truncate'}`}>
                      {ROUTE_ICONS[item.id]}
                      {!isCompact && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isCompact && badgeCount > 0 && (
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isActive ? 'text-slate-300' : 'text-amber-700'
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Account footer */}
      <div className="border-t border-slate-200 p-2.5">
        {!isCompact && (
          <div className="mb-2 px-2.5 py-1.5">
            <p className="truncate text-xs font-semibold text-slate-900">{user.full_name}</p>
            <p className="mt-0.5 truncate text-[11px] text-slate-500">
              {formatRoleLabel(user.role)}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={onLogout}
          title={isCompact ? 'Sign out' : undefined}
          className={`flex w-full items-center rounded-md text-xs font-semibold text-slate-700 transition-colors hover:bg-rose-50 hover:text-rose-700 ${
            isCompact ? 'justify-center p-2.5' : 'gap-2.5 px-2.5 py-2'
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!isCompact && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col print:hidden transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-72'
        }`}
      >
        {renderNavContent(collapsed)}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-slate-900/40"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white">
            {renderNavContent(false)}
          </aside>
        </div>
      )}

      {/* Main viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-6 print:hidden">
          <div className="flex min-w-0 items-center gap-2.5 text-sm">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex rounded-md p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="hidden text-slate-500 whitespace-nowrap sm:inline">{groupLabel}</span>
            <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-slate-400 sm:inline" />
            <h1 className="truncate font-semibold text-slate-900 whitespace-nowrap">{itemLabel}</h1>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-xs text-slate-500 md:inline whitespace-nowrap">
              {user.email} <span aria-hidden="true">·</span> {formatRoleLabel(user.role)}
            </span>
            {onOpenAlerts && (
              <button
                type="button"
                onClick={onOpenAlerts}
                title="Alarm & Saran CRM"
                aria-label="Open CRM Alarms and Suggestions"
                className={`relative inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  crmCriticalCount > 0
                    ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                    : crmAlertCount > 0
                      ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Bell className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Alarm</span>
                {crmAlertCount > 0 && (
                  <span
                    className={`rounded-sm px-1.5 py-0.2 font-mono text-[10px] font-bold tabular-nums text-white ${
                      crmCriticalCount > 0 ? 'bg-rose-600' : 'bg-amber-600'
                    }`}
                  >
                    {crmAlertCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </header>

        <main
          className={`flex-1 min-w-0 print:p-0 ${
            activeRoute === 'explore-map' ? 'p-0' : 'p-4 lg:p-6'
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
