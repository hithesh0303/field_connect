import React, { useMemo, useState } from 'react';
import {
  LayoutDashboard,
  FileEdit,
  Send,
  Home,
  WifiOff,
  Wifi,
  RefreshCw,
  Users,
  ShieldAlert,
  BarChart3,
  FileSpreadsheet,
  ScrollText,
  LogOut,
  Menu,
  X,
  ClipboardCheck,
} from 'lucide-react';
import { FieldCollectProvider, useFieldCollect } from './context/FieldCollectContext';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { SurveyBuilderView } from './components/SurveyBuilderView';
import { AssignmentsView } from './components/AssignmentsView';
import { HouseholdsView } from './components/HouseholdsView';
import { OfflineCaptureView } from './components/OfflineCaptureView';
import { SyncManagerView } from './components/SyncManagerView';
import { EnumeratorTrackingView } from './components/EnumeratorTrackingView';
import { DataQualityView } from './components/DataQualityView';
import { AnalyticsMapView } from './components/AnalyticsMapView';
import { ExportReportsView } from './components/ExportReportsView';
import { AuditLogsView } from './components/AuditLogsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import type { UserRole } from './types/fieldcollect';

interface NavItem {
  id: string;
  label: string;
  group: string;
  icon: React.FC<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Overview', group: 'Workspace', icon: LayoutDashboard, roles: ['admin', 'enumerator', 'researcher'] },
  { id: 'survey-builder', label: 'Form Builder', group: 'Module 1 · Authoring', icon: FileEdit, roles: ['admin', 'researcher'] },
  { id: 'assignments', label: 'Survey Assignments', group: 'Module 1 · Authoring', icon: Send, roles: ['admin', 'researcher'] },
  { id: 'households', label: 'Households', group: 'Module 2 · Field Capture', icon: Home, roles: ['admin', 'enumerator', 'researcher'] },
  { id: 'offline-capture', label: 'Offline Collection', group: 'Module 2 · Field Capture', icon: ClipboardCheck, roles: ['admin', 'enumerator', 'researcher'] },
  { id: 'sync-manager', label: 'Sync & Conflicts', group: 'Module 3 · Replication', icon: RefreshCw, roles: ['admin', 'enumerator', 'researcher'] },
  { id: 'enumerators', label: 'Enumerator Tracking', group: 'Module 4 · Oversight', icon: Users, roles: ['admin', 'researcher'] },
  { id: 'data-quality', label: 'Data Quality', group: 'Module 4 · Oversight', icon: ShieldAlert, roles: ['admin', 'researcher'] },
  { id: 'analytics', label: 'Analytics & GPS Map', group: 'Module 4 · Oversight', icon: BarChart3, roles: ['admin', 'researcher'] },
  { id: 'exports', label: 'Exports & Reports', group: 'Module 4 · Oversight', icon: FileSpreadsheet, roles: ['admin', 'researcher'] },
  { id: 'audit-logs', label: 'Audit Logs', group: 'Module 4 · Oversight', icon: ScrollText, roles: ['admin'] },
];

const AppShell: React.FC = () => {
  const {
    authUser,
    loadingAuth,
    signOut,
    switchDemoRole,
    isOnline,
    syncQueue,
    toasts,
  } = useFieldCollect();

  const [activePage, setActivePage] = useState('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const visibleNav = useMemo(() => {
    if (!authUser) return [];
    return NAV_ITEMS.filter((item) => item.roles.includes(authUser.role));
  }, [authUser]);

  const groupedNav = useMemo(() => {
    const groups: Array<{ group: string; items: NavItem[] }> = [];
    for (const item of visibleNav) {
      let existing = groups.find((g) => g.group === item.group);
      if (!existing) {
        existing = { group: item.group, items: [] };
        groups.push(existing);
      }
      existing.items.push(item);
    }
    return groups;
  }, [visibleNav]);

  const pendingSyncCount = syncQueue.filter((q) => q.status === 'pending' || q.status === 'failed').length;

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <img src="/icon.svg" alt="FieldCollect" className="h-10 w-10 mx-auto rounded-lg" />
          <div className="font-display text-sm font-semibold text-slate-700">
            Initializing FieldCollect Workspace...
          </div>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return <LoginView />;
  }

  // Fallback to dashboard if active page isn't permitted for current RBAC role
  const effectivePage = visibleNav.some((n) => n.id === activePage) ? activePage : 'dashboard';
  const activeNavMeta = visibleNav.find((n) => n.id === effectivePage) ?? visibleNav[0];

  const handleNavClick = (id: string) => {
    setActivePage(id);
    setMobileNavOpen(false);
  };

  const renderPage = () => {
    switch (effectivePage) {
      case 'survey-builder':
        return <SurveyBuilderView />;
      case 'assignments':
        return <AssignmentsView />;
      case 'households':
        return <HouseholdsView />;
      case 'offline-capture':
        return <OfflineCaptureView />;
      case 'sync-manager':
        return <SyncManagerView />;
      case 'enumerators':
        return <EnumeratorTrackingView />;
      case 'data-quality':
        return <DataQualityView />;
      case 'analytics':
        return <AnalyticsMapView />;
      case 'exports':
        return <ExportReportsView />;
      case 'audit-logs':
        return <AuditLogsView />;
      default:
        return <DashboardView onNavigate={handleNavClick} />;
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-900 text-slate-200">
      <div className="h-16 px-5 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="FieldCollect" className="h-7 w-7 rounded-md" />
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
            FieldCollect
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groupedNav.map((grp) => (
          <div key={grp.group}>
            <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400">
              {grp.group}
            </div>
            <div className="space-y-0.5">
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = effectivePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'sync-manager' && pendingSyncCount > 0 && (
                      <span className="font-mono text-[11px] font-semibold text-amber-300 tabular-nums">
                        {pendingSyncCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-800 space-y-3 shrink-0">
        <div className="text-xs">
          <div className="font-semibold text-white truncate">{authUser.fullName}</div>
          <div className="text-[11px] text-slate-400 truncate">
            {authUser.role.toUpperCase()} · {authUser.email}
          </div>
        </div>
        <button
          type="button"
          onClick={signOut}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left, Actions Right */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs sm:text-sm truncate">
              <span className="font-display font-semibold text-slate-400 hidden sm:inline">
                FieldCollect
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-900 truncate">
                {activeNavMeta?.label || 'Overview'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${
                isOnline ? 'text-emerald-700' : 'text-amber-800'
              }`}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline Mode'}</span>
            </span>

            <PWAInstallButton />

            {authUser.canSwitchDemoRole && (
              <select
                aria-label="Switch RBAC role context"
                value={authUser.role}
                onChange={(e) => switchDemoRole(e.target.value as UserRole)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <option value="admin">Role: Admin</option>
                <option value="enumerator">Role: Enumerator</option>
                <option value="researcher">Role: Researcher</option>
              </select>
            )}
          </div>
        </header>

        {/* Offline Banner when disconnected */}
        {!isOnline && (
          <div className="bg-amber-600 text-white px-4 sm:px-6 py-2 text-xs font-medium flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              Offline Mode Active — Survey definitions are loaded from IndexedDB and submissions are encrypted locally with AES-256-GCM.
            </span>
            <button
              type="button"
              onClick={() => handleNavClick('sync-manager')}
              className="underline font-semibold whitespace-nowrap cursor-pointer"
            >
              Queue ({pendingSyncCount})
            </button>
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {renderPage()}
        </main>
      </div>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${
                t.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : t.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-950'
                  : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <FieldCollectProvider>
      <AppShell />
    </FieldCollectProvider>
  );
}
