import { useMemo, useRef, useState, useCallback, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { fetchCrewWrap, fetchWrap } from '@festie/shared/services';
import { useFestivalStore, useAuthStore, useCrewStore, useUIStore } from '@festie/shared/stores';
import { COPY } from '@festie/shared/constants';
import { useFestivalArchivedById } from '@festie/shared/hooks';
import type { CrewWrapResponse, WrapResponse } from '@festie/shared/types';
import {
  buildWrapCards,
  crewAwardRows,
  crewWrapCaption,
  bothLovedLabel,
  CREW_SHARE_LOCKED,
  LOVED_SECTION_LABEL,
  lovedTogetherLabel,
  othersWithoutTopSetsLabel,
  festivalLoadState,
  formatAmount,
  isWrapUnlocked,
  lovedByLabel,
  artistOf,
  selectSetsToRate,
  sortRatingsForWrap,
  WRAP_TAB_LABELS,
  wrapByline,
} from '@festie/shared/utils';
import GuestTeaser from '../components/features/GuestTeaser';
import EmptyState from '../components/ui/EmptyState';
import FestivalLoadError from '../components/features/FestivalLoadError';
import { Card } from '../components/ui/Card';
import { loadErrorMessage } from '../components/crew/loadErrorMessage';
import WrapSkeleton from '../components/ui/skeletons/WrapSkeleton';
import Button, { buttonClasses } from '../components/ui/Button';
import Switch from '../components/ui/Switch';
import CrewWrapPoster from '../components/features/CrewWrapPoster';
import { useToast } from '../lib/toastContext';
import { useRouteFestivalId } from '../hooks/useRouteFestivalId';
import { sharePoster, wrapShareLink } from '../lib/sharePoster';
import WrapHero from '../components/wrap/WrapHero';
import PosterPreview from '../components/wrap/PosterPreview';
import WrapCarousel from '../components/wrap/WrapCarousel';
import SegmentedTablist from '../components/ui/SegmentedTablist';
import { RATING_META } from '../lib/ratingIcon';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';
import { Sparkles, Trophy, Share2, Users, Images } from 'lucide-react';
import { CONCEPT_ICON } from '../lib/conceptIcons';
import { ArtistNameButton } from '../components/features/ArtistName';

const WrapIcon = CONCEPT_ICON.wrap;

/** Rows of "Everything you rated" shown before the Show all control. */
const RATED_PREVIEW_ROWS = 10;

const CTA_LINK =
  'inline-flex min-h-11 items-center rounded-full border border-border px-5 text-sm font-semibold text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

export default function WrapPage() {
  return (
    <>
      <h1 className="sr-only">{COPY.wrap.name}</h1>
      <RenderErrorBoundary name="wrap">
        <WrapPageInner />
      </RenderErrorBoundary>
    </>
  );
}

function WrapPageInner() {
  const search = useSearch({ from: '/wrap' });
  const user = useAuthStore((s) => s.user);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const showHandle = useUIStore((s) => s.wrapShowHandle);
  const setShowHandle = useUIStore((s) => s.setWrapShowHandle);
  const navigate = useNavigate();
  const { toast, toastError } = useToast();
  const [sharing, setSharing] = useState(false);
  const [tab, setTab] = useState<'me' | 'crew'>('me');
  const [showAllRated, setShowAllRated] = useState(false);
  const ratedHeadingRef = useRef<HTMLHeadingElement>(null);

  const festivalId = useRouteFestivalId(search.festival);
  const archived = useFestivalArchivedById(festivalId);
  const loadState = useFestivalStore((s) => festivalLoadState(s));
  const slug = useFestivalStore((s) => s.festivals.find((f) => f.id === festivalId)?.slug);
  // The active crew belongs to one festival; only send it for that festival's wrap.
  const crewParam = activeCrew && activeCrew.festivalId === festivalId ? activeCrew.id : null;

  const { data, isLoading, isError, error, refetch } = useQuery<WrapResponse>({
    queryKey: ['wrap', festivalId, crewParam],
    queryFn: () =>
      fetchWrap(festivalId!, crewParam),
    enabled: !!festivalId && !!user,
  });

  // Hooks above and below must run on every render, before the early returns.
  // Stage colours come from the loaded festival; another festival's wrap gets neutral rails.
  const stages = useFestivalStore((s) => (s.currentFestival?.id === festivalId ? s.stages : undefined));
  const cards = useMemo(() => (data ? buildWrapCards(data, stages) : []), [data, stages]);
  const toRate = useMemo(() => (data ? selectSetsToRate(data.planned, data.festival) : []), [data]);
  const allSorted = useMemo(() => sortRatingsForWrap(data?.allRatings || []), [data?.allRatings]);

  const handleShare = useCallback(
    async (node: HTMLElement, index: number) => {
      if (!data) return;
      setSharing(true);
      try {
        await sharePoster(
          node,
          `festie-wrap-${data.festival.id}-${index + 1}.png`,
          `My ${COPY.wrap.name}`,
          toast,
          wrapShareLink(slug, data.festival.name),
        );
      } catch (e: unknown) {
        // AbortError = user cancelled share sheet; suppress.
        const isAbort = e instanceof DOMException && e.name === 'AbortError';
        if (!isAbort) toastError(e, `Couldn't share your ${COPY.wrap.name}. Try again.`);
      } finally {
        setSharing(false);
      }
    },
    [data, slug, toast, toastError],
  );

  if (!user) return <GuestTeaser mode="wrap" />;

  if (!festivalId) {
    if (loadState === 'error') return <FestivalLoadError />;
    if (loadState === 'loading') return <WrapSkeleton />;
    return (
      <div className="max-w-lg mx-auto">
        <Card padding="lg">
          <EmptyState
            icon={<Sparkles className="w-12 h-12" aria-hidden="true" />}
            title="Select a festival first"
            description={`Your ${COPY.wrap.name} appears here once a festival ends.`}
          />
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return <WrapSkeleton />;
  }
  if (isError || !data) {
    return (
      <div className="max-w-lg mx-auto">
        <Card padding="lg">
          <EmptyState
            icon={<Sparkles className="w-12 h-12" aria-hidden="true" />}
            title={`Couldn't load your ${COPY.wrap.name}`}
            description={loadErrorMessage(error, `Something went wrong loading your ${COPY.wrap.name}.`)}
            cta={{ label: 'Try again', onClick: () => refetch() }}
          />
        </Card>
      </div>
    );
  }

  if (!isWrapUnlocked(data.festival)) {
    return (
      <div className="max-w-lg mx-auto min-h-[calc(100dvh-200px)] flex items-center justify-center">
        <Card padding="lg">
          <EmptyState
            icon={<WrapIcon className="w-16! h-16!" aria-hidden="true" />}
            title={COPY.wrap.pending.title}
            description={COPY.wrap.pending.description}
          />
        </Card>
      </div>
    );
  }

  // Tab bar — Personal vs Crew wrap.
  const tabBar = (
    <div className="max-w-lg mx-auto">
      <SegmentedTablist
        label="Wrap view"
        panelId="wrap-tab-panel"
        options={[
          { value: 'me', label: WRAP_TAB_LABELS.me },
          { value: 'crew', label: WRAP_TAB_LABELS.crew },
        ]}
        value={tab}
        onChange={setTab}
        tone="soft"
        className="grid grid-cols-2 gap-1 bg-bg-card"
        tabClassName="min-h-11 text-sm transition-colors"
      />
    </div>
  );

  const festivalName = data.festival.name;

  const byline = wrapByline(data.festival, user.username ?? null, showHandle);

  // The tab bar holds one position in the tree for both views, so a switch never remounts it and focus stays on the tab.
  // It sits outside the panel that its tabs control.
  const showPoster = tab === 'me' && cards.length > 0;
  let panel: ReactNode;
  if (tab === 'crew') {
    const crew = data.crew;
    const sameAsActive = !!crew && activeCrew?.id === crew.id;
    panel = (
      <div id="wrap-tab-panel" role="tabpanel" aria-labelledby={`wrap-tab-panel-tab-${tab}`}>
        <CrewWrapTab
          crewId={crew?.id ?? null}
          crewName={crew?.name ?? 'Your crew'}
          festivalId={festivalId}
          festivalName={festivalName}
          byline={wrapByline(data.festival, null, false)}
          photoAlbumUrl={sameAsActive ? (activeCrew?.photoAlbumUrl ?? null) : (crew?.photoAlbumUrl ?? null)}
        />
      </div>
    );
  } else if (cards.length === 0) {
    const icon = <WrapIcon className="w-16! h-16!" aria-hidden="true" />;
    const hasCrewWrap = (data.crew?.memberCount ?? 0) >= 2;
    panel = (
      <div id="wrap-tab-panel" role="tabpanel" aria-labelledby={`wrap-tab-panel-tab-${tab}`} className="max-w-lg mx-auto pt-4">
        <Card padding="lg">
          {archived ? (
            <EmptyState
              icon={icon}
              title={COPY.wrap.emptyEnded.title}
              description={COPY.wrap.emptyEnded.description}
              cta={hasCrewWrap ? { label: COPY.wrap.emptyEnded.cta, onClick: () => setTab('crew') } : undefined}
            />
          ) : (
            <EmptyState
              icon={icon}
              title={COPY.wrap.empty.title}
              description={COPY.wrap.empty.description}
              cta={
                archived === false
                  ? { label: COPY.wrap.empty.cta, onClick: () => void navigate({ to: '/caught', search: { festival: festivalId } }) }
                  : undefined
              }
            />
          )}
        </Card>
      </div>
    );
  } else {
    panel = (
      <div
        id="wrap-tab-panel"
        role="tabpanel"
        aria-labelledby={`wrap-tab-panel-tab-${tab}`}
        className="max-w-lg w-full mx-auto flex flex-col gap-6 pt-6 pb-6"
      >
        {user.username && (
          <div className="flex items-center gap-3 rounded-xl border border-border bg-bg-card p-3">
            <p id="wrap-handle-title" className="min-w-0 flex-1 text-sm text-text-primary">
              Show @{user.username} on cards
            </p>
            <Switch checked={showHandle} onChange={setShowHandle} labelledBy="wrap-handle-title" />
          </div>
        )}

        {toRate.length > 0 && (
          <div className="flex items-center gap-3 rounded-lg border border-accent-aqua/40 bg-accent-aqua/10 p-4">
            <p className="flex-1 text-sm font-medium text-text-primary">
              {toRate.length} {toRate.length === 1 ? 'set' : 'sets'} still to rate
            </p>
            <Link
              to="/rate"
              search={{ festival: festivalId }}
              className={buttonClasses({ size: 'sm' })}
            >
              Rate your night
            </Link>
          </div>
        )}

        <Link
          to="/caught"
          search={{ festival: festivalId }}
          className="inline-flex min-h-11 items-center self-start rounded-full border border-border px-5 text-sm font-semibold text-text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        >
          What you caught
        </Link>

        {/* Full list */}
        {allSorted.length > 0 && (
          <section>
            <h2 ref={ratedHeadingRef} className="text-xs uppercase tracking-[var(--letter-spacing-caps)] text-text-secondary mb-3 scroll-mt-4">
              Everything you rated
            </h2>
            <ul id="wrap-rated-list" className="list-none m-0 rounded-lg bg-bg-card border border-border p-4">
              {(showAllRated ? allSorted : allSorted.slice(0, RATED_PREVIEW_ROWS)).map((s) => (
                <li
                  key={s.setId}
                  className="flex items-center gap-3 py-2 border-b border-border last:border-b-0 first:pt-0 last:pb-0"
                >
                  <RatingTag rating={s.rating} compact />
                  <span className="flex-1 min-w-0 text-sm text-text-primary break-words [overflow-wrap:anywhere] line-clamp-2"><ArtistNameButton name={artistOf(s)} /></span>
                  {s.stageName && <span className="max-w-[40%] shrink-0 truncate text-xs text-text-muted">{s.stageName}</span>}
                </li>
              ))}
            </ul>
            {allSorted.length > RATED_PREVIEW_ROWS && (
              <Button
                variant="secondary"
                fullWidth
                className="mt-3 min-h-[44px]"
                aria-expanded={showAllRated}
                aria-controls="wrap-rated-list"
                onClick={() => {
                  // Collapsing from the bottom of a long list would strand the user below it: return to the heading.
                  if (showAllRated) ratedHeadingRef.current?.scrollIntoView({ block: 'start' });
                  setShowAllRated((v) => !v);
                }}
              >
                {showAllRated ? 'Show fewer' : `Show all ${allSorted.length}`}
              </Button>
            )}
          </section>
        )}
      </div>
    );
  }

  return (
    <div>
      {/* Poster first (DP-43); the You/Crew switch and the extras sit under the share button. */}
      {showPoster ? (
        <div className="-mx-6 mt-2 mb-6">
          <WrapCarousel
            cards={cards}
            festivalName={festivalName}
            byline={byline}
            sharing={sharing}
            onShare={handleShare}
          />
        </div>
      ) : null}
      {tabBar}
      {panel}
    </div>
  );
}

/** Rating as icon + word, so a rating is never colour or glyph alone. */
function RatingTag({ rating, compact = false }: { rating: number; compact?: boolean }) {
  const meta = RATING_META[rating];
  const Icon = meta?.Icon ?? Trophy;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-text-secondary ${compact ? 'w-[4.5rem] text-xs shrink-0' : 'mt-2 text-sm'}`}
    >
      <Icon className="w-4 h-4" aria-hidden="true" />
      {meta?.label ?? `${rating}/5`}
    </span>
  );
}

// Crew wrap tab — fetches GET /ratings/crew-wrap/:crewId/:festivalId and renders
// the shared recap, sharing the poster through the same sharePoster pipeline as the personal wrap.
function CrewWrapTab({
  crewId,
  crewName,
  festivalId,
  festivalName,
  byline,
  photoAlbumUrl,
}: {
  crewId: string | null;
  crewName: string;
  festivalId: string;
  festivalName: string;
  byline: string | null;
  photoAlbumUrl: string | null;
}) {
  const navigate = useNavigate();
  const archived = useFestivalArchivedById(festivalId);
  const { toast, toastError } = useToast();
  const posterRef = useRef<HTMLDivElement>(null);
  const slug = useFestivalStore((s) => s.festivals.find((f) => f.id === festivalId)?.slug);
  const [sharing, setSharing] = useState(false);
  const [showMoney, setShowMoney] = useState(false);
  const [showAllSets, setShowAllSets] = useState(false);
  const seenHeadingRef = useRef<HTMLHeadingElement>(null);
  const myUserId = useAuthStore((s) => s.user?.id);

  const { data, isLoading, isError, error, refetch } = useQuery<CrewWrapResponse>({
    queryKey: ['crew-wrap', crewId, festivalId],
    queryFn: () => fetchCrewWrap(crewId!, festivalId),
    enabled: !!crewId,
  });

  const wrap = data?.wrap;

  const handleShare = useCallback(async () => {
    if (!posterRef.current) return;
    setSharing(true);
    try {
      await sharePoster(
        posterRef.current,
        `festie-crew-wrap-${crewId}.png`,
        `Our ${COPY.wrap.crewName}`,
        toast,
        wrapShareLink(slug, festivalName),
      );
    } catch (e: unknown) {
      const isAbort = e instanceof DOMException && e.name === 'AbortError';
      if (!isAbort) toastError(e, `Couldn't share the ${COPY.wrap.crewName}. Try again.`);
    } finally {
      setSharing(false);
    }
  }, [crewId, slug, festivalName, toast, toastError]);

  if (!crewId) {
    return (
      <div className="max-w-lg mx-auto pt-4">
        <Card padding="lg">
          <EmptyState
            icon={<Users className="w-12 h-12" aria-hidden="true" />}
            title="No active crew"
            description={`Join or select a crew to see your ${COPY.wrap.crewName}.`}
            cta={{ label: 'Go to Crew', onClick: () => void navigate({ to: '/crew' }) }}
          />
        </Card>
      </div>
    );
  }
  if (isLoading) {
    return (
      <div role="status" aria-busy="true" aria-label={`Loading your ${COPY.wrap.crewName}`} className="max-w-lg mx-auto pt-4 space-y-3">
        <div className="skeleton-shimmer h-32 w-full rounded-xl" aria-hidden="true" />
        <div className="skeleton-shimmer h-32 w-full rounded-xl" aria-hidden="true" />
      </div>
    );
  }
  if (isError || !wrap) {
    return (
      <div className="max-w-lg mx-auto pt-4">
        <Card padding="lg">
          <EmptyState
            icon={<Users className="w-12 h-12" aria-hidden="true" />}
            title={`Couldn't load your ${COPY.wrap.crewName}`}
            description={loadErrorMessage(error, `Something went wrong loading the ${COPY.wrap.crewName}.`)}
            cta={{ label: 'Try again', onClick: () => refetch() }}
          />
        </Card>
      </div>
    );
  }

  const awardRows = crewAwardRows(wrap.awards, myUserId);
  const hasData =
    wrap.memberCount > 0 &&
    (wrap.topOverlap !== null || wrap.biggestSpender !== null || wrap.setsSeenTogether.length > 0 || wrap.totalSplit > 0 || awardRows.length > 0);
  // The poster leads with the loved count, so there is nothing to share at zero.
  const canShare = hasData && wrap.setsSeenTogether.length > 0;
  const hasMoney = wrap.totalSplit > 0 || wrap.biggestSpender !== null;
  const ranked = wrap.perMember.filter((m) => m.topSets.length > 0);
  const others = othersWithoutTopSetsLabel(wrap.perMember.length - ranked.length);

  return (
    <div className="max-w-lg mx-auto flex flex-col gap-4 pt-4 pb-6">
      <header className="text-center space-y-1">
        <h2 className="text-xl font-display font-bold text-text-primary leading-tight">{crewName}</h2>
        <p className="text-sm text-text-secondary">{crewWrapCaption(festivalName, wrap)}</p>
      </header>

      {hasData ? (
        <>
          {wrap.setsSeenTogether.length > 0 && (
            <WrapHero value={wrap.setsSeenTogether.length} label={lovedTogetherLabel(wrap.setsSeenTogether.length)} />
          )}

          {wrap.setsSeenTogether.length > 0 && (
            <section>
              <h2 ref={seenHeadingRef} className="flex items-center gap-2 text-xs uppercase tracking-[var(--letter-spacing-caps)] text-text-secondary mb-3 scroll-mt-4">
                <span className="w-2 h-2 rounded-full bg-accent-aqua" aria-hidden="true" />
                {LOVED_SECTION_LABEL}
              </h2>
              <ul id="wrap-seen-list" className="list-none m-0 rounded-lg bg-bg-card border border-border p-4 space-y-2">
                {(showAllSets ? wrap.setsSeenTogether : wrap.setsSeenTogether.slice(0, RATED_PREVIEW_ROWS)).map((s) => (
                  <li key={s.setId} className="flex items-center gap-3">
                    <span className="flex-1 min-w-0 text-sm text-text-primary break-words [overflow-wrap:anywhere] line-clamp-2"><ArtistNameButton name={artistOf(s)} /></span>
                    <span className="text-xs font-semibold text-accent-aqua">{lovedByLabel(s.count)}</span>
                  </li>
                ))}
              </ul>
              {wrap.setsSeenTogether.length > RATED_PREVIEW_ROWS && (
                <Button
                  variant="secondary"
                  fullWidth
                  className="mt-3 min-h-[44px]"
                  aria-expanded={showAllSets}
                  aria-controls="wrap-seen-list"
                  onClick={() => {
                    if (showAllSets) seenHeadingRef.current?.scrollIntoView({ block: 'start' });
                    setShowAllSets((v) => !v);
                  }}
                >
                  {showAllSets ? 'Show fewer' : `Show all ${wrap.setsSeenTogether.length}`}
                </Button>
              )}
            </section>
          )}

          {/* Superlatives: only a result gets a card. A missing one is left out, not shown as a call to action. */}
          {(wrap.topOverlap || wrap.biggestSpender) && (
            <section className="flex flex-col gap-3">
              {wrap.topOverlap && (
                <Superlative
                  label="Most-overlapping taste"
                  value={`${wrap.topOverlap.aName} + ${wrap.topOverlap.bName}`}
                  sub={
                    bothLovedLabel(wrap.topOverlap.shared) +
                    (wrap.topOverlap.sharedSets.length ? ` · ${wrap.topOverlap.sharedSets.slice(0, 3).join(', ')}` : '')
                  }
                />
              )}
              {wrap.biggestSpender && (
                <Superlative
                  label="Biggest spender"
                  value={wrap.biggestSpender.name}
                  sub={`paid ${formatAmount(wrap.biggestSpender.amount, wrap.currency)}`}
                />
              )}
            </section>
          )}
        </>
      ) : (
        // One empty card, instead of a hero of zeros and two cards that are not results. A crew of one is told to invite.
        <Card padding="lg" data-testid="crew-wrap-empty">
          {wrap.memberCount < 2 ? (
            <EmptyState
              icon={<Users className="w-12 h-12" aria-hidden="true" />}
              title="Invite a crewmate to see your Crew Wrap"
              description="The Crew Wrap compares your crew: sets you loved together, shared taste and what you spent."
              cta={{ label: 'Invite a crewmate', onClick: () => void navigate({ to: '/crew', search: { tab: 'members' } }) }}
            />
          ) : (
            <>
              <EmptyState
                icon={<Trophy className="w-12 h-12" aria-hidden="true" />}
                title={`Your ${COPY.wrap.crewName} is still empty`}
                description="It fills with the sets you rated together and the money your crew split."
              />
              <div className="flex flex-wrap justify-center gap-3">
                <Link to="/rate" search={{ festival: festivalId }} className={CTA_LINK}>
                  Rate your sets
                </Link>
                <Link to="/crew" search={{ tab: 'money' }} className={CTA_LINK}>
                  Add an expense
                </Link>
              </div>
            </>
          )}
        </Card>
      )}

      {awardRows.length > 0 && (
        <section aria-labelledby="crew-awards-title">
          <h2
            id="crew-awards-title"
            className="flex items-center gap-2 text-xs uppercase tracking-[var(--letter-spacing-caps)] text-text-secondary mb-3"
          >
            <span className="w-2 h-2 rounded-full bg-accent-amber" aria-hidden="true" />
            Crew awards
          </h2>
          <ul className="list-none m-0 rounded-lg bg-bg-card border border-border p-4 space-y-3">
            {awardRows.map((row) => (
              <li key={row.userId} className="flex flex-col gap-1 text-sm">
                <span className="font-bold text-text-primary break-words [overflow-wrap:anywhere]">{row.name}</span>
                <span className="text-text-secondary">{row.label}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Per-member top picks */}
      {ranked.length > 0 && (
        <section>
          <h2 className="flex items-center gap-2 text-xs uppercase tracking-[var(--letter-spacing-caps)] text-text-secondary mb-3">
            <span className="w-2 h-2 rounded-full bg-accent-coral" aria-hidden="true" />
            Everyone's top 3 sets
          </h2>
          <div className="space-y-3">
            {ranked.map((m) => (
              <div key={m.userId} className="rounded-lg bg-bg-card border border-border p-4">
                <div className="text-sm font-semibold text-text-primary mb-1 break-words [overflow-wrap:anywhere]">{m.name}</div>
                <div className="flex flex-wrap gap-2">
                  {m.topSets.map((s) => (
                    <span
                      key={s.setId}
                      className="text-xs px-2 py-1 rounded-full bg-bg-secondary border border-border text-text-secondary inline-flex min-w-0 max-w-full items-center gap-1 break-words [overflow-wrap:anywhere]"
                    >
                      {(() => {
                        const Icon = RATING_META[s.rating]?.Icon ?? Trophy;
                        return <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />;
                      })()}
                      <ArtistNameButton name={artistOf(s)} />
                      <span className="shrink-0">{RATING_META[s.rating]?.label ?? `${s.rating}/5`}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {others && <p className="mt-3 text-xs text-text-muted">{others}</p>}
        </section>
      )}

      {photoAlbumUrl && (
        <a
          href={photoAlbumUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClasses({ variant: 'secondary', fullWidth: true, className: 'min-h-[44px]' })}
        >
          <Images className="w-4 h-4" aria-hidden="true" />
          Open the photo album
        </a>
      )}

      {/* Poster preview + share — only once there is a loved set to put on it */}
      {canShare ? (
        <section className="flex flex-col gap-3">
          {hasMoney && (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-bg-card p-3">
              <div className="min-w-0 flex-1 text-sm text-text-primary">
                <p id="wrap-money-title">Show money on poster</p>
                <p id="wrap-money-hint" className="text-xs text-text-secondary">
                  {COPY.wrap.moneyHint}
                </p>
              </div>
              <Switch checked={showMoney} onChange={setShowMoney} labelledBy="wrap-money-title" describedBy="wrap-money-hint" />
            </div>
          )}
          <PosterPreview ref={posterRef} caption>
            <CrewWrapPoster crewName={crewName} festivalName={festivalName} wrap={wrap} showMoney={showMoney && hasMoney} byline={byline} />
          </PosterPreview>
          <Button variant="primary" fullWidth isLoading={sharing} onClick={handleShare} className="min-h-[44px]">
            <Share2 className="w-4 h-4" aria-hidden="true" />
            Share {COPY.wrap.crewName}
          </Button>
        </section>
      ) : hasData && archived === false ? (
        <p className="text-center text-sm text-text-secondary">{CREW_SHARE_LOCKED}</p>
      ) : null}
    </div>
  );
}

function Superlative({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg bg-bg-card border border-border p-4">
      <div className="text-xs uppercase tracking-[var(--letter-spacing-caps)] text-text-muted">{label}</div>
      <div className="text-base font-bold text-text-primary mt-1 break-words [overflow-wrap:anywhere]">{value}</div>
      {sub && <div className="text-xs text-text-secondary mt-0.5">{sub}</div>}
    </div>
  );
}
