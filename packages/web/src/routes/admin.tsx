import React, { lazy, Suspense, useEffect, useRef } from 'react';
import { useAuthStore } from '@festie/shared';
import { useNavigate } from '@tanstack/react-router';
import EmptyState from '../components/ui/EmptyState';
import LoadingState from '../components/ui/LoadingState';
import AdminLayout from '../components/admin/AdminLayout';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import AdminCommandPalette, { openAdminPalette } from '../components/admin/AdminCommandPalette';
import { useOpenReportCount, usePendingArtistReviewCount, useReviewQueue } from '../components/admin/adminQueries';
import { ADMIN_TABS, useAdminSearch, type AdminTab } from '../components/admin/useAdminSearch';
import { startTabPrefetch } from '../components/admin/prefetchTabs';
import { LayoutDashboard, Tent, Users, UsersRound, ClipboardList, TrendingUp, Search, MicVocal, Building2, ListChecks, Flag } from 'lucide-react';

// Each tab loads on demand. The loaders are named so the prefetch below can start a load before the click.
const loadDashboard = () => import('../components/admin/AdminDashboard');
const loadFestivals = () => import('../components/admin/AdminFestivals');
const loadUsers = () => import('../components/admin/AdminUsers');
const loadCrews = () => import('../components/admin/AdminCrews');
const loadAudit = () => import('../components/admin/AdminAudit');
const loadAnalytics = () => import('../components/admin/AdminAnalytics');
const loadArtists = () => import('../components/admin/AdminArtists');
const loadArtistReview = () => import('../components/admin/AdminArtistReview');
const loadOrganizations = () => import('../components/admin/AdminOrganizations');
const loadReports = () => import('../components/admin/AdminReports');
const AdminDashboard = lazy(loadDashboard);
const AdminFestivals = lazy(loadFestivals);
const AdminUsers = lazy(loadUsers);
const AdminCrews = lazy(loadCrews);
const AdminAudit = lazy(loadAudit);
const AdminAnalytics = lazy(loadAnalytics);
const AdminArtists = lazy(loadArtists);
const AdminArtistReview = lazy(loadArtistReview);
const AdminOrganizations = lazy(loadOrganizations);
const AdminReports = lazy(loadReports);

const TAB_LOADERS: Record<AdminTab, () => Promise<unknown>> = {
  dashboard: loadDashboard,
  festivals: loadFestivals,
  users: loadUsers,
  crews: loadCrews,
  audit: loadAudit,
  analytics: loadAnalytics,
  artists: loadArtists,
  review: loadArtistReview,
  organizations: loadOrganizations,
  reports: loadReports,
};

const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

export default function AdminPanel() {
  return (
    <RenderErrorBoundary name="admin">
      <AdminPanelInner />
    </RenderErrorBoundary>
  );
}

function AdminPanelInner() {
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const [{ tab }, setAdminSearch] = useAdminSearch();
  const activeTab: AdminTab = ADMIN_TABS.find((t) => t === tab) ?? ADMIN_TABS[0];
  // The owner of a festival waiting for review is promised a reply, so the admin sees the count without opening Organizations.
  const reviewQueue = useReviewQueue(!!user?.isAdmin && user.organizerPlatform !== false);
  const waiting = reviewQueue.data?.requests.length ?? 0;
  const isAdmin = !!user?.isAdmin;
  const artistReviews = usePendingArtistReviewCount(isAdmin).data ?? 0;
  const openReports = useOpenReportCount(isAdmin).data;
  const withCount = (label: string, count: number, more = false) => (count ? `${label} (${count}${more ? '+' : ''})` : label);

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard /> },
    { id: 'festivals', label: 'Festivals', icon: <Tent /> },
    { id: 'users', label: 'Users', icon: <Users /> },
    { id: 'crews', label: 'Crews', icon: <UsersRound /> },
    { id: 'audit', label: 'Audit log', icon: <ClipboardList /> },
    { id: 'analytics', label: 'Analytics', icon: <TrendingUp /> },
    { id: 'organizations', label: waiting ? `Organizations (${waiting})` : 'Organizations', icon: <Building2 /> },
    { id: 'artists', label: 'Artists', icon: <MicVocal /> },
    { id: 'review', label: withCount('Artist review', artistReviews), icon: <ListChecks /> },
    { id: 'reports', label: withCount('Reports', openReports?.count ?? 0, openReports?.more), icon: <Flag /> },
  ].filter((t) => t.id !== 'organizations' || user?.organizerPlatform !== false) as Array<{
    id: AdminTab;
    label: string;
    icon: React.ReactNode;
  }>;

  // The sidebar buttons follow this order, so a hovered or focused button names its tab by position.
  const tabIds = useRef<AdminTab[]>([]);
  tabIds.current = tabs.map((t) => t.id);
  useEffect(() => {
    if (!isAdmin || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    return startTabPrefetch(TAB_LOADERS, tabIds);
  }, [isAdmin]);

  if (!user?.isAdmin) {
    return (
      <EmptyState
        headingLevel={1}
        title="You don't have access to Admin"
        description="Sign in with an admin account, or head back to your schedule."
        cta={{ label: 'Back to the schedule', onClick: () => navigate({ to: '/cards' }) }}
      />
    );
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <AdminDashboard />;
      case 'festivals':
        return <AdminFestivals />;
      case 'users':
        return <AdminUsers />;
      case 'crews':
        return <AdminCrews />;
      case 'audit':
        return <AdminAudit />;
      case 'organizations':
        return <AdminOrganizations />;
      case 'artists':
        return <AdminArtists />;
      case 'review':
        return <AdminArtistReview />;
      case 'reports':
        return <AdminReports />;
      case 'analytics':
        return <AdminAnalytics />;
      default:
        return null;
    }
  };

  return (
    <AdminLayout
      title="Admin"
      description="Manage system, festivals, organizations, users, and view analytics"
      activeTab={activeTab}
      onTabChange={(next) => setAdminSearch({ tab: next as AdminTab })}
      tabs={tabs}
      headerAction={
        <button
          type="button"
          onClick={openAdminPalette}
          className="inline-flex items-center gap-2 min-h-11 px-3 rounded-md border border-glass-border text-sm text-text-secondary hover:text-text-primary transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        >
          <Search className="w-4 h-4" aria-hidden="true" />
          <span>
            Find<span className="sr-only"> a festival, artist, organization, report, user, crew or invite code</span>
          </span>
          <kbd className="hidden md:inline text-xs text-text-muted">{IS_MAC ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>
      }
    >
      <AdminCommandPalette />
      <Suspense fallback={<LoadingState label="Loading…" />}>{renderContent()}</Suspense>
    </AdminLayout>
  );
}
