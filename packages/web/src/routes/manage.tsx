import React, { useEffect, useRef, useState } from 'react';
import { useRovingTabs } from '../hooks/useRovingTabs';
import Button from '../components/ui/Button';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { fetchManageMe } from '@festie/shared/services/organizer';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { useResendVerification, useVerificationSent } from '@festie/shared/hooks/useResendVerification';
import AdminFestivals from '../components/admin/AdminFestivals';
import { useAdminSearch } from '../components/admin/useAdminSearch';
import { useManageFestivals } from '../components/admin/adminQueries';
import ManageArtists from '../components/manage/ManageArtists';
import ManageActivity from '../components/manage/ManageActivity';
import ManageTeam from '../components/manage/ManageTeam';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import EmptyState from '../components/ui/EmptyState';
import Select from '../components/ui/Select';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import LoadingState from '../components/ui/LoadingState';
import { useToast } from '../lib/toastContext';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { cn } from '../lib/utils';

const SECTION_LABEL = { festivals: 'Festivals', team: 'Team', artists: 'Artists', activity: 'Activity' } as const;
type Section = keyof typeof SECTION_LABEL;
const MANAGE_PANEL_ID = 'manage-tabpanel';
const manageTabId = (id: Section) => `manage-tab-${id}`;

/** The section switcher as a tablist. It mounts only while the tabs show, so the roving hook binds to a live element. */
function ManageSectionTabs({ tabs, active, onSelect }: { tabs: readonly Section[]; active: string; onSelect: (id: Section) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useRovingTabs(ref);
  return (
    <div ref={ref} role="tablist" aria-label="Manage section" className="flex flex-wrap gap-2">
      {tabs.map((id) => (
        <Button
          key={id}
          size="sm"
          variant={active === id ? 'primary' : 'secondary'}
          role="tab"
          id={manageTabId(id)}
          aria-selected={active === id}
          aria-controls={MANAGE_PANEL_ID}
          onClick={() => onSelect(id)}
        >
          {SECTION_LABEL[id]}
        </Button>
      ))}
    </div>
  );
}

export default function ManagePage() {
  return (
    <RenderErrorBoundary name="manage">
      <ManagePageInner />
    </RenderErrorBoundary>
  );
}

/**
 * /manage: the festivals of the organizations the signed-in user belongs to (plan-v3 section 5).
 * GET /manage/me first claims every pending membership that matches the confirmed email, so a person
 * added before they had an account sees the organization on the first load.
 */
function ManagePageInner() {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const { busy: resending, resend } = useResendVerification(
    'Could not resend the email. Try again.',
    (ok) => ok && toast(ACCOUNT_COPY.verifySent, 'success'),
    (message) => toast(message, 'error'),
  );
  const { cooldown } = useVerificationSent();
  // The organization the team screen and a new festival start from, and which screen is open. An open festival
  // or an import owns the page, so the tabs step aside until the member goes back to the list.
  const [orgId, setOrgId] = useState('');
  const [section, setSection] = useState<'festivals' | 'team' | 'artists' | 'activity'>('festivals');
  // The Team and Artists sections report unsaved drafts, so a tab or organization switch asks before it drops them.
  const [dirty, setDirty] = useState(false);
  const { confirmLeave, guardDialog } = useUnsavedChangesGuard(dirty);
  const [search] = useAdminSearch('/manage');
  const editing = !!(search.festival || search.view);
  const me = useQuery({ queryKey: ['manage', 'me'], queryFn: fetchManageMe, retry: false, refetchOnMount: 'always' });
  // The list does not depend on /manage/me, so it starts now and the festivals are on screen when the organizations arrive.
  // The festival list screen reads the same query.
  const festivals = useManageFestivals(user?.organizerPlatform !== false);
  // /manage/me claims pending invitations, and a list that raced it can miss the festivals of a newly claimed
  // organization. An organization with no festival in the list may be such a case, so the list loads once more after the claim.
  const recheckedFestivals = useRef(false);
  useEffect(() => {
    if (recheckedFestivals.current || !me.data || me.isFetching || !festivals.isSuccess || festivals.isFetching) return;
    recheckedFestivals.current = true;
    const listed = new Set(festivals.data.map((f) => f.organizationId));
    if (me.data.organizations.some((o) => !listed.has(o.id))) void festivals.refetch();
  }, [me.data, me.isFetching, festivals]);

  let body: React.ReactNode;
  // Only an organization has the festival list and editor, which can use a wide window. The other panels are
  // one-column forms and rows with a button at the far end, so they stay at 46rem.
  let wide = false;
  if (me.isPending) {
    body = <LoadingState label="Loading your organizations…" />;
  } else if (user?.organizerPlatform === false) {
    body = <EmptyState title="Organizer tools are paused right now" description="Check back soon. Your festivals and team are safe." />;
  } else if (me.isLoadingError) { // Not isError: a failed reload would remove the open screen and the text typed in it.
    body = (
      <EmptyState
        illustration="loadError"
        title="Couldn't load your organizations"
        description={mapErrorToUserMessage(me.error, 'Check your connection, then try again.')}
        cta={{ label: RETRY_LABEL, onClick: () => void me.refetch() }}
      />
    );
  } else if (me.data.organizations.length === 0) {
    // An unconfirmed email is why nothing shows yet; the banner above already says so.
    body = !me.data.emailConfirmed ? null : (
      <>
        <EmptyState
          title="You are not part of an organization on Festie yet"
          description="If a venue added you, sign in with the email address they used."
        />
        <p className="text-center text-sm text-text-secondary">
          Questions?{' '}
          <a href="mailto:support@festie.us" className="inline-flex min-h-11 items-center text-accent-aqua underline">
            Contact us
          </a>
        </p>
      </>
    );
  } else {
    wide = true;
    const organizations = me.data.organizations;
    const current = organizations.find((o) => o.id === orgId) ?? organizations[0]!;
    // A refetch can demote the member while Activity is open; the open section follows the tabs they still have.
    const tabs = current.role === 'owner' ? (['festivals', 'team', 'artists', 'activity'] as const) : (['festivals', 'team', 'artists'] as const);
    const active = (tabs as readonly string[]).includes(section) ? section : 'festivals';
    body = (
      <>
        {!editing && (
          <div className="flex flex-wrap items-end justify-between gap-3">
            {organizations.length > 1 ? (
              <label className="flex flex-col gap-1 text-sm text-text-muted">
                Organization
                <Select
                  value={current.id}
                  onChange={(e) => {
                    const next = e.target.value;
                    confirmLeave(() => {
                      setOrgId(next);
                      // The next organization may not offer the open tab (Activity is owner-only).
                      setSection('festivals');
                    });
                  }}
                  className="w-auto"
                >
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </label>
            ) : (
              <p className="text-sm text-text-secondary">
                <span className="text-text-muted">Organization: </span>
                {current.name}
              </p>
            )}
            <ManageSectionTabs
              tabs={tabs}
              active={active}
              onSelect={(id) =>
                confirmLeave(() => {
                  setSection(id);
                })
              }
            />
          </div>
        )}
        <div {...(editing ? {} : { role: 'tabpanel', id: MANAGE_PANEL_ID, 'aria-labelledby': manageTabId(active as Section) })} className={cn('space-y-4', !editing && active !== 'festivals' && 'max-w-[46rem]')}>
          {!editing && (
            <h2 className="type-heading text-text-primary">{SECTION_LABEL[active as Section]}</h2>
          )}
          {active === 'team' && !editing ? (
            <ManageTeam key={current.id} organization={current} onDirtyChange={setDirty} />
          ) : active === 'artists' && !editing ? (
            <ManageArtists key={current.id} organization={current} onDirtyChange={setDirty} />
          ) : active === 'activity' && !editing ? (
            <ManageActivity key={current.id} organizationId={current.id} />
          ) : (
            <AdminFestivals mode="organizer" organizations={organizations} defaultOrgId={current.id} />
          )}
        </div>
      </>
    );
  }

  return (
    <div className={cn('mx-auto w-full max-w-3xl space-y-4 px-4 py-6', wide && 'lg:max-w-6xl')}>
      <h1 className="type-heading text-text-primary">Manage your festivals</h1>
      {me.data && !me.data.emailConfirmed && (
        <div role="status" className="flex flex-col gap-2 rounded-xl border border-accent-amber p-3 text-sm text-text-primary sm:flex-row sm:items-center sm:justify-between">
          <p>Confirm your email to see and edit your organization&apos;s festivals.</p>
          <Button size="sm" disabled={resending || cooldown > 0} title={cooldown > 0 ? ACCOUNT_COPY.verifyCooldownA11y(cooldown) : undefined} onClick={() => void resend()}>
            Resend email
          </Button>
        </div>
      )}
      {body}
      {guardDialog}
    </div>
  );
}
