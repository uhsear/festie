import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@festie/shared';
import { fetchAdminDashboard } from '@festie/shared/services/admin';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import {
  auditActionLabel,
  dashboardStatRows,
  describeHealth,
  healthDetailRows,
  timeAgoFromIso,
} from '@festie/shared/utils';
import { CircleCheck, CircleHelp, ClipboardList, Music, Tent, TriangleAlert, Users } from 'lucide-react';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';
import { cn } from '../../lib/utils';
import { ADMIN_QUERY_OPTIONS, adminKeys, useOpenReportCount, usePendingArtistReviewCount, useReviewQueue } from './adminQueries';
import { useAdminSearch } from './useAdminSearch';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

const STAT_ICONS = {
  users: <Users />,
  festivals: <Tent />,
  profiles: <ClipboardList />,
  picks: <Music />,
};

const HEALTH_ICONS = {
  ok: <CircleCheck className="w-5 h-5 text-accent-green shrink-0" aria-hidden="true" />,
  warn: <TriangleAlert className="w-5 h-5 text-accent-amber shrink-0" aria-hidden="true" />,
  unknown: <CircleHelp className="w-5 h-5 text-text-muted shrink-0" aria-hidden="true" />,
};

/**
 * Admin dashboard overview with stats, health, and recent activity
 */
export default function AdminDashboard() {
  const [, setAdminSearch] = useAdminSearch();
  const { data, error, isError, isPending, isFetching, refetch } = useQuery({
    queryKey: adminKeys.dashboard,
    queryFn: fetchAdminDashboard,
    ...ADMIN_QUERY_OPTIONS,
  });
  // The same query the Organizations tab label reads, so the admin sees the count here without a second request.
  const organizerPlatformOn = useAuthStore((state) => state.user?.organizerPlatform !== false);
  const waiting = useReviewQueue(organizerPlatformOn).data?.requests.length ?? 0;
  const artistReviews = usePendingArtistReviewCount().data ?? 0;
  const openReports = useOpenReportCount().data;

  if (isPending) {
    return <LoadingState label="Loading dashboard…" />;
  }

  if (isError || !data) {
    return (
      <EmptyState
        title="Couldn't load the dashboard"
        description={mapErrorToUserMessage(error, 'Check your connection, then try again.')}
        cta={{ label: RETRY_LABEL, onClick: () => void refetch() }}
      />
    );
  }

  const { stats, health, recentActivity } = data;
  const healthLine = describeHealth(health);

  return (
    <div className="space-y-8">
      {[
        waiting > 0 && {
          tab: 'organizations' as const,
          text: `${waiting === 1 ? '1 festival is waiting' : `${waiting} festivals are waiting`} for review.`,
          open: 'Organizations',
        },
        artistReviews > 0 && {
          tab: 'review' as const,
          text: `${artistReviews === 1 ? '1 artist review item is' : `${artistReviews} artist review items are`} waiting.`,
          open: 'Artist review',
        },
        !!openReports?.count && {
          tab: 'reports' as const,
          text: `${openReports.count}${openReports.more ? '+' : ''} ${openReports.count === 1 && !openReports.more ? 'report is' : 'reports are'} open.`,
          open: 'Reports',
        },
      ]
        .filter((banner) => banner !== false)
        .map((banner) => (
          <button
            key={banner.tab}
            type="button"
            onClick={() => setAdminSearch({ tab: banner.tab })}
            className="w-full text-left rounded-xl border border-accent-amber p-4 min-h-11 text-sm text-accent-amber hover:bg-bg-card/80 transition-colors"
          >
            {banner.text} Open {banner.open}.
          </button>
        ))}
      {/* Stats Grid */}
      <div>
        <h2 className="type-heading text-text-primary mb-4">Statistics</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {dashboardStatRows(stats).map((card) => (
            <button
              key={card.key}
              type="button"
              aria-describedby={`admin-stat-open-${card.key}`}
              onClick={() => setAdminSearch({ tab: card.target })}
              className="text-left bg-bg-card/60 backdrop-blur-xl border border-glass-border rounded-xl p-4 min-h-11 hover:bg-bg-card/80 transition-colors"
            >
              <div className={cn('mb-2 [&_svg]:w-6 [&_svg]:h-6 text-accent-aqua')} aria-hidden="true">
                {STAT_ICONS[card.key]}
              </div>
              <div className="text-3xl font-bold text-text-primary">{card.value}</div>
              <div className="text-sm text-text-primary mt-1">{card.label}</div>
              <div className="text-xs text-text-muted">{card.hint}</div>
              <span id={`admin-stat-open-${card.key}`} hidden>
                Open {card.target}.
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Health */}
      <div>
        <h2 className="type-heading text-text-primary mb-4">Health</h2>
        <div className="bg-bg-card/60 backdrop-blur-xl border border-glass-border rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            {HEALTH_ICONS[healthLine.tone]}
            <p className="text-text-primary">{healthLine.text}</p>
          </div>
          {health && (
            <details>
              <summary className="cursor-pointer text-sm text-text-muted min-h-11 flex items-center">Details</summary>
              <p className="text-xs text-text-muted mb-3">This server process. A restart resets these numbers.</p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                {healthDetailRows(health).map((row) => (
                  <div key={row.label}>
                    <dt className="text-xs text-text-muted">{row.label}</dt>
                    <dd className="text-sm text-text-primary">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
          <a
            href="/api/v1/admin/status"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block text-sm text-accent-aqua underline"
          >
            Open the full status page
          </a>
        </div>
      </div>

      {/* Recent Activity */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="type-heading text-text-primary">Recent admin activity</h2>
          <button
            type="button"
            onClick={() => setAdminSearch({ tab: 'audit' })}
            className="px-4 py-2 min-h-11 rounded-xl text-sm font-medium text-accent-aqua hover:bg-accent-aqua/10 transition-colors"
          >
            See all
          </button>
        </div>
        {recentActivity.length === 0 ? (
          <p className="text-text-muted text-sm">No recent activity</p>
        ) : (
          <div className="bg-bg-card/60 backdrop-blur-xl border border-glass-border rounded-xl overflow-hidden">
            <div className="divide-y divide-glass-border">
              {recentActivity.slice(0, 10).map((activity) => (
                <div key={activity.id} className="px-6 py-4 hover:bg-bg-primary/20 transition-colors">
                  <div className="text-sm font-medium text-text-primary">
                    {auditActionLabel(activity.action)}
                    {activity.status === 'failure' && (
                      <span className="ml-2 px-2 py-0.5 rounded-full bg-accent-coral/20 text-[var(--color-coral-tint-text)] text-xs">
                        Failed
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-text-muted mt-1">
                    {activity.actorUsername ?? 'System'} · {timeAgoFromIso(activity.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Refresh button */}
      <div className="flex justify-center pt-4">
        <button
          onClick={() => void refetch()}
          disabled={isFetching}
          className="px-6 py-2 min-h-11 rounded-xl bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors text-sm font-medium border border-accent-aqua/30 disabled:opacity-60"
        >
          Refresh Dashboard
        </button>
      </div>
    </div>
  );
}
