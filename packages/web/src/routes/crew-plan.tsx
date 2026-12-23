import React, { useEffect, useRef } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useAuthStore, useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useToast } from '../lib/toastContext';
import { useFestivalCrew, useCrewHub, usePicks } from '@festie/shared/hooks';
import {
  artistDisplayName,
  slotHeading,
  formatTimeOrRaw,
  formatSetTimeRange,
  memberSummary,
  meetingTimeDisplay,
  noFestivalCrewCopy,
  crewPickAddedMessage,
  crewPlanTitle,
  crewPickCountLabel,
  CREW_TOP_PICKS_TITLE,
  resolveFestivalTimeZone,
  whereaboutLine,
} from '@festie/shared/utils';
import { useNow } from '../hooks/useSetStatus';
import { COPY, PRIORITY_LABEL } from '@festie/shared/constants';
import type { FestivalSet, Priority } from '@festie/shared/types';
import CrewFacesRow from '../components/crew/CrewFacesRow';
import FreshnessChip from '../components/features/FreshnessChip';
import EmptyState from '../components/ui/EmptyState';
import Button from '../components/ui/Button';
import PriorityIcon from '../components/ui/PriorityIcon';
import CrewPlanSkeleton from '../components/ui/skeletons/CrewPlanSkeleton';
import { Card } from '../components/ui/Card';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { Check, MapPin, Home, CalendarClock, Users, ArrowLeft, Star, Sparkles, Vote, Navigation } from 'lucide-react';
import ArtistName from '../components/features/ArtistName';

// The plan renders from the persisted cache first (useCrewHub reads the stores),
// then refreshes statuses, meeting points and polls. It shows the user's crew of the
// selected festival and never switches the festival to fit a crew (useFestivalCrew).
// Per-priority badge tint using the priority tokens (must=coral, want=aqua,
// maybe=amber). Static literal class strings so Tailwind detects them.
const PRIORITY_BADGE: Record<Priority, string> = {
  must: 'bg-priority-must/10 text-priority-must',
  'want-to-see': 'bg-priority-want/15 text-priority-want',
  maybe: 'bg-priority-maybe/15 text-priority-maybe',
};

// Same outlined pill as the secondary Button, so a link and a button on this page read alike.
const PILL_LINK =
  'inline-flex items-center justify-center min-h-11 px-4 rounded-full border border-accent-aqua/70 text-[length:var(--font-size-14)] font-semibold text-accent-aqua hover:border-accent-aqua hover:text-text-primary transition-colors duration-(--duration-med) ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';
// One title style for every card: no rule under it, one icon tint.
const CARD_HEADER = 'border-b-0 pb-0 mb-2';
// Sized here because without preflight an unsized h2 renders at the browser's 24px, as big as the page title.
const CARD_TITLE = 'type-title text-text-primary';
const CARD_ICON = 'w-5 h-5 text-text-secondary flex-shrink-0';

// A plain click opens the set panel on this page; a modified click keeps the /set/:id link for a new tab.
// Going through the deep-link route would end on the schedule and skip this plan on Back.
function openSetInPlace(setDetailSet: (set: FestivalSet) => void, set: FestivalSet) {
  return (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    setDetailSet(set);
  };
}

export default function CrewPlanView() {
  return (
    <RenderErrorBoundary name="crew-plan">
      <CrewPlanInner />
    </RenderErrorBoundary>
  );
}

function CrewPlanInner() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { status, crew, festivalName, hasCrews, retry: retryCrew } = useFestivalCrew();
  const crewError = useCrewStore((s) => s.error);

  useEffect(() => {
    if (!user) navigate({ to: '/login', search: { next: '/crew-plan' } }).catch(() => {});
  }, [user, navigate]);

  if (!user) {
    return (
      <p role="status" className="px-6 py-8 text-text-secondary">
        Redirecting to sign in…
      </p>
    );
  }

  if (status === 'loading') return <CrewPlanSkeleton />;

  if (status === 'error') {
    return (
      <Gate>
        <EmptyState
          icon={<Users className="w-12 h-12" aria-hidden="true" />}
          title="Couldn't load your crew"
          description={crewError ?? 'Check your connection, then try again.'}
          cta={{ label: 'Try again', onClick: retryCrew }}
        />
      </Gate>
    );
  }

  if (status === 'joining') {
    return (
      <Gate>
        <EmptyState
          icon={<Users className="w-12 h-12" aria-hidden="true" />}
          title="Joining when you're back online"
          description="Your join is saved on this device. The crew opens once you reconnect."
        />
      </Gate>
    );
  }

  if (status === 'none' || !crew) {
    const forFestival = hasCrews ? noFestivalCrewCopy(festivalName) : null;
    return (
      <Gate>
        <EmptyState
          icon={<Users className="w-12 h-12" aria-hidden="true" />}
          title={forFestival?.title ?? 'No crew yet'}
          description={forFestival?.description ?? 'Make a crew or join one with a code to plan together.'}
          cta={{ label: 'Create or join a crew', onClick: () => navigate({ to: '/crew' }) }}
        />
      </Gate>
    );
  }

  return <CrewPlanContent />;
}

function Gate({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-4 pb-6 max-w-[600px] mx-auto w-full">
      <h1 className="sr-only">Crew plan</h1>
      <BackLink />
      <Card padding="lg">{children}</Card>
    </div>
  );
}

function CrewPlanContent() {
  const navigate = useNavigate();
  const hub = useCrewHub(useNow());
  const { savePick, removePick } = usePicks();
  const { toastUndo, toastError } = useToast();
  const sets = useFestivalStore((s) => s.sets);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const stages = useFestivalStore((s) => s.stages);
  const festivalDays = useFestivalStore((s) => s.days);
  const setDetailSet = useUIStore((s) => s.setDetailSet);
  const { crew, isOwner, ownerName, meetingPoint, isPast, upNext, howWeDid, mix, whereabouts, openPolls, myPicks } =
    hub;

  // The Add button and the Added chip swap places, so focus follows the swap: to Added after Add, back to Add after Undo.
  const focusAfterSwap = useRef<string | null>(null);
  useEffect(() => {
    const id = focusAfterSwap.current;
    if (!id) return;
    const control = Array.from(document.querySelectorAll<HTMLElement>('[data-pick-control]')).find(
      (el) => el.dataset.pickControl === id,
    );
    if (!control) return;
    focusAfterSwap.current = null;
    control.focus();
  }, [myPicks]);

  if (!crew) return null;

  const openCrew = (tab: 'find' | 'members' | 'plan') => navigate({ to: '/crew', search: { tab } }).catch(() => {});
  const memberLabel = `${hub.memberCount} ${hub.memberCount === 1 ? 'member' : 'members'}`;
  // After the festival an empty section has nothing to show and nothing left to add.
  const showMeetUp = !isPast || !!meetingPoint;
  const showHomeBase = !isPast || !!(crew.homeBaseLocation || crew.homeBaseTime);

  return (
    <div className="space-y-4 pb-6 max-w-[600px] mx-auto w-full min-w-0">
      <BackLink />

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <h1 className="type-heading text-text-primary break-words">{crewPlanTitle(crew.name)}</h1>
          <p className="type-label text-text-secondary">
            {hub.festivalName ? `${hub.festivalName} · ` : ''}
            {memberLabel}
          </p>
        </div>
        <FreshnessChip surface="crew" />
      </div>

      <CrewFacesRow />

      {/* Where the crew meets: the next meeting point, and the standing Home Base. */}
      {(showMeetUp || showHomeBase) && (
        <Card padding="md" className="divide-y divide-border-light">
          {showMeetUp && (
            <section className="pb-4 last:pb-0" aria-labelledby="plan-meetup-heading">
              <Card.Header className={CARD_HEADER}>
                <MapPin className={CARD_ICON} aria-hidden="true" />
                <h2 id="plan-meetup-heading" className={CARD_TITLE}>Meet up</h2>
              </Card.Header>
              <Card.Body>
                {meetingPoint ? (
                  <div className="space-y-1">
                    <p className="text-text-primary font-medium break-words">{meetingPoint.label}</p>
                    <p className="type-label text-text-secondary break-words">{meetingPoint.location}</p>
                    {meetingPoint.meet_at && (
                      <p className="type-label text-accent-aqua font-medium">
                        {
                          meetingTimeDisplay(
                            meetingPoint.meet_at,
                            meetingPoint.recurs_daily,
                            festivalDays,
                            new Date(),
                            resolveFestivalTimeZone(currentFestival),
                          ).label
                        }
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="type-label text-text-secondary">No meeting point yet.</p>
                    <Button variant="secondary" size="sm" onClick={() => openCrew('find')}>
                      Add meeting point
                    </Button>
                  </div>
                )}
              </Card.Body>
            </section>
          )}
          {showHomeBase && (
            <section className="pt-4 first:pt-0" aria-labelledby="plan-homebase-heading">
              <Card.Header className={CARD_HEADER}>
                <Home className={CARD_ICON} aria-hidden="true" />
                <h2 id="plan-homebase-heading" className={CARD_TITLE}>{COPY.homeBase.name}</h2>
              </Card.Header>
              <Card.Body>
                {crew.homeBaseLocation || crew.homeBaseTime ? (
                  <div className="space-y-1">
                    {crew.homeBaseLocation && <p className="text-text-primary font-medium break-words">{crew.homeBaseLocation}</p>}
                    {crew.homeBaseTime && (
                      <p className="type-label text-text-secondary break-words">
                        {formatTimeOrRaw(crew.homeBaseTime)}
                      </p>
                    )}
                  </div>
                ) : isOwner ? (
                  <div className="space-y-2">
                    <p className="type-label text-text-secondary">No Home Base yet.</p>
                    <Button variant="secondary" size="sm" onClick={() => openCrew('find')}>
                      {COPY.homeBase.set}
                    </Button>
                  </div>
                ) : (
                  <p className="type-label text-text-secondary">
                    No Home Base yet. Ask {ownerName ?? 'the crew owner'} to set one.
                  </p>
                )}
              </Card.Body>
            </section>
          )}
        </Card>
      )}

      {/* A crew of one has nobody to compare with. */}
      {isPast && hub.memberCount > 1 && (
        <Card padding="md">
          <Card.Header className={CARD_HEADER}>
            <Star className={CARD_ICON} aria-hidden="true" />
            <h2 className={CARD_TITLE}>{CREW_TOP_PICKS_TITLE}</h2>
          </Card.Header>
          <Card.Body className="space-y-2">
            {howWeDid.length === 0 ? (
              <p className="type-label text-text-secondary">Your crew had no picks in common at this festival.</p>
            ) : (
              <ul className="list-none m-0 p-0 space-y-1">
                {howWeDid.map((e) => (
                  <li key={e.set.id} className="flex flex-col justify-center min-h-11 type-label">
                    <span className="text-text-primary font-medium">
                      <ArtistName set={e.set} />
                    </span>
                    <Link
                      to="/set/$setId"
                      params={{ setId: e.set.id }}
                      onClick={openSetInPlace(setDetailSet, e.set)}
                      aria-label={`${artistDisplayName(e.set)}, ${crewPickCountLabel(e.count, 'picked')}. Open set`}
                      className="text-text-secondary hover:underline"
                    >
                      {crewPickCountLabel(e.count, 'picked')}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link to="/wrap" className={PILL_LINK}>
              {COPY.wrap.open}
            </Link>
          </Card.Body>
        </Card>
      )}
      {!isPast && (
        <Card padding="md">
          <Card.Header className={CARD_HEADER}>
            <CalendarClock className={CARD_ICON} aria-hidden="true" />
            <h2 className={CARD_TITLE}>Up next</h2>
          </Card.Header>
          <Card.Body className="space-y-4">
            {upNext.length === 0 ? (
              <div className="space-y-2">
                <p className="type-label text-text-secondary">No crew picks coming up.</p>
                <div className="flex flex-wrap gap-x-4">
                  <Link to="/cards" className={PILL_LINK}>
                    Browse the lineup
                  </Link>
                  <Link to="/crew" search={{ tab: 'members' }} className={PILL_LINK}>
                    Invite your crew
                  </Link>
                </div>
              </div>
            ) : (
              upNext.map((slot) => (
                <div key={slot.startMs} className="space-y-2">
                  <h3 className="type-caption uppercase tracking-[var(--letter-spacing-caps)] text-text-secondary font-semibold">
                    {slotHeading(slot, festivalDays ?? [])}
                  </h3>
                  <ul className="list-none m-0 p-0 space-y-1.5">
                    {slot.groups.map((g) => {
                      const stageName = stages?.find((st) => st.id === g.set.stageId)?.name;
                      return (
                        <li key={g.set.id} className="flex items-center gap-2">
                          <Link
                            to="/set/$setId"
                            params={{ setId: g.set.id }}
                            onClick={openSetInPlace(setDetailSet, g.set)}
                            className="flex flex-1 min-w-0 items-start gap-2 min-h-11 type-label hover:underline"
                          >
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded type-caption font-bold flex-shrink-0 ${PRIORITY_BADGE[g.priority]}`}
                            >
                              <PriorityIcon priority={g.priority} className="w-4 h-4" filled />
                              {PRIORITY_LABEL[g.priority]}
                            </span>
                            <span className="min-w-0 break-words">
                              <span className="text-text-primary font-medium">{artistDisplayName(g.set)}</span>
                              <span className="text-text-secondary tabular-nums"> · {formatSetTimeRange(g.set) || 'TBA'}</span>
                              {stageName && <span className="text-text-secondary"> · {stageName}</span>}
                              <span className="text-text-secondary"> · {memberSummary(g.names)}</span>
                            </span>
                          </Link>
                          {myPicks[g.set.id] ? (
                            <span
                              role="status"
                              tabIndex={-1}
                              data-pick-control={g.set.id}
                              aria-label={`${artistDisplayName(g.set)} added to my picks`}
                              className="inline-flex items-center gap-1 min-h-11 px-2 type-label text-text-secondary outline-none"
                            >
                              <Check className="w-4 h-4" aria-hidden="true" />
                              Added
                            </span>
                          ) : currentFestival && (
                            <Button
                              variant="utility"
                              size="sm"
                              aria-label={`Add ${artistDisplayName(g.set)} to my picks`}
                              data-pick-control={g.set.id}
                              onClick={() => {
                                focusAfterSwap.current = g.set.id;
                                const festivalId = currentFestival.id;
                                const message = crewPickAddedMessage({
                                  set: g.set,
                                  priority: g.priority,
                                  sets: sets ?? [],
                                  myPicks,
                                  days: festivalDays ?? [],
                                  timeZone: resolveFestivalTimeZone(currentFestival),
                                  stages,
                                  b2bSeparator: currentFestival.b2bSeparator,
                                });
                                toastUndo(message, () => {
                                  focusAfterSwap.current = g.set.id;
                                  removePick(festivalId, g.set.id).catch((err: unknown) => {
                                    focusAfterSwap.current = null;
                                    toastError(err, COPY.crewPickAdded.undoFailed);
                                  });
                                });
                                savePick(festivalId, g.set.id, g.priority).catch((err: unknown) => {
                                  focusAfterSwap.current = null;
                                  toastError(err, COPY.crewPickAdded.failed);
                                });
                              }}
                            >
                              Add
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </Card.Body>
        </Card>
      )}

      {!isPast && mix.length > 0 && (
        <Card padding="md">
          <Card.Header className={CARD_HEADER}>
            <Sparkles className={CARD_ICON} aria-hidden="true" />
            <h2 className={CARD_TITLE}>Crew mix</h2>
          </Card.Header>
          <Card.Body>
            <ul className="list-none m-0 p-0 space-y-1">
              {mix.map((e) => (
                <li key={e.set.id} className="flex flex-col justify-center min-h-11 type-label">
                  <span className="text-text-primary font-medium">
                    <ArtistName set={e.set} />
                  </span>
                  <Link
                    to="/set/$setId"
                    params={{ setId: e.set.id }}
                    onClick={openSetInPlace(setDetailSet, e.set)}
                    aria-label={`${artistDisplayName(e.set)}, ${crewPickCountLabel(e.count, 'want')}. Open set`}
                    className="text-text-secondary hover:underline"
                  >
                    {crewPickCountLabel(e.count, 'want')}
                  </Link>
                </li>
              ))}
            </ul>
          </Card.Body>
        </Card>
      )}

      {whereabouts.length > 0 && (
        <Card padding="md">
          <Card.Header className={CARD_HEADER}>
            <Navigation className={CARD_ICON} aria-hidden="true" />
            <h2 className={CARD_TITLE}>Where everyone is</h2>
          </Card.Header>
          <Card.Body className="space-y-2">
            <ul className="list-none m-0 p-0 space-y-1">
              {whereabouts.map((w) => (
                <li
                  key={w.userId}
                  className={`type-label break-words ${w.sos ? 'text-text-danger font-semibold' : 'text-text-secondary'}`}
                >
                  {whereaboutLine(w)}
                </li>
              ))}
            </ul>
            {hub.whereaboutsMore > 0 && (
              <p className="type-label text-text-secondary">
                +{hub.whereaboutsMore} more. Open {COPY.find.name} to see everyone.
              </p>
            )}
            <Button variant="secondary" size="sm" onClick={() => openCrew('find')}>
              {`Open ${COPY.find.name}`}
            </Button>
          </Card.Body>
        </Card>
      )}

      {openPolls.length > 0 && (
        <Card padding="md">
          <Card.Header className={CARD_HEADER}>
            <Vote className={CARD_ICON} aria-hidden="true" />
            <h2 className={CARD_TITLE}>Open polls</h2>
          </Card.Header>
          <Card.Body className="space-y-2">
            <ul className="list-none m-0 p-0 space-y-1">
              {openPolls.slice(0, 2).map((p) => (
                <li key={p.id} className="type-label text-text-primary">
                  {p.question}
                </li>
              ))}
            </ul>
            {openPolls.length > 2 && <p className="type-label text-text-secondary">+{openPolls.length - 2} more</p>}
            <Button variant="secondary" size="sm" onClick={() => openCrew('plan')}>
              Vote
            </Button>
          </Card.Body>
        </Card>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <Link
      to="/crew"
      aria-label="Back to crew"
      className="inline-flex items-center gap-1.5 min-h-11 min-w-11 type-label font-medium text-text-primary hover:text-accent-aqua transition-colors"
    >
      <ArrowLeft className="w-4 h-4" aria-hidden="true" />
      <span>Back to crew</span>
    </Link>
  );
}
