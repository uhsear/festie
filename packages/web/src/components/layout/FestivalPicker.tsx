import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Check, ChevronDown, ChevronLeft, ChevronRight, Share2 } from 'lucide-react';
import { useFestivalStore } from '@festie/shared/stores';
import {
  buildFestivalPageUrl,
  festivalPickerSections,
  filterFestivals,
  FESTIVAL_SEARCH_THRESHOLD,
  festivalStatus,
  formatFestivalDateRange,
} from '@festie/shared/utils';
import { ARCHIVE_COPY, DISCOVER_COPY, FESTIVAL_SHARE_COPY } from '@festie/shared/constants';
import type { Festival } from '@festie/shared/types';
import Dialog from '../ui/Dialog';
import FollowButton from '../features/FollowButton';
import Button from '../ui/Button';
import Input from '../ui/Input';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../../lib/toastContext';
import { cn } from '../../lib/utils';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

/**
 * Festival switcher: a pill trigger that opens a dialog grouped Live now /
 * Upcoming / Dates to come / Past, with dates and place. Replaces the native select, which showed
 * only names and read "Select Festival" until the list loaded.
 */
export default function FestivalPicker() {
  const festivals = useFestivalStore((s) => s.festivals);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const selectFestival = useFestivalStore((s) => s.selectFestival);
  const isLoading = useFestivalStore((s) => s.isLoading);
  const loadError = useFestivalStore((s) => s.error);
  const loadFestivals = useFestivalStore((s) => s.loadFestivals);
  const archivedFestivals = useFestivalStore((s) => s.archivedFestivals);
  const archivedLoaded = useFestivalStore((s) => s.archivedLoaded);
  const archivedLoading = useFestivalStore((s) => s.archivedLoading);
  const archivedError = useFestivalStore((s) => s.archivedError);
  const loadArchivedFestivals = useFestivalStore((s) => s.loadArchivedFestivals);
  const { toast, toastError } = useToast();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [query, setQuery] = useState('');
  // 'past' is the archive: past festivals kept for good, opened read-only.
  const [view, setView] = useState<'active' | 'past'>('active');

  const backRef = useRef<HTMLButtonElement>(null);
  const pastOpenRef = useRef<HTMLButtonElement>(null);
  const viewChanged = useRef(false);

  // The button that switched the view unmounts with it. Hand focus to its counterpart so keyboard and screen-reader users keep their place.
  useEffect(() => {
    if (!viewChanged.current) return;
    (view === 'past' ? backRef : pastOpenRef).current?.focus();
  }, [view]);

  // A carried-over query keeps the field visible so it can always be edited or cleared.
  const showSearch = (view === 'past' ? archivedFestivals : festivals).length > FESTIVAL_SEARCH_THRESHOLD || query.trim() !== '';
  const groups = useMemo(
    () =>
      // Live and just-ended festivals have nothing left to follow.
      festivalPickerSections(filterFestivals(festivals, query)).map((group) => ({
        ...group,
        followable: group.key === 'upcoming' || group.key === 'undated',
      })),
    [festivals, query],
  );
  const archivedMatches = useMemo(() => filterFestivals(archivedFestivals, query), [archivedFestivals, query]);

  const matchCount = groups.reduce((n, g) => n + g.items.length, 0);

  // One always-mounted region: a live region inserted with its text is often missed (see toastContext).
  const q = query.trim();
  const countText = (n: number) => `${n} ${n === 1 ? 'festival' : 'festivals'}`;
  let liveMessage: string;
  if (view === 'past') {
    if (archivedFestivals.length > 0) liveMessage = q ? (archivedMatches.length > 0 ? `${ARCHIVE_COPY.pickerSection}: ${countText(archivedMatches.length)}` : `No past festival matches "${q}".`) : ARCHIVE_COPY.pickerSection;
    else liveMessage = archivedError ? '' : archivedLoaded ? ARCHIVE_COPY.pickerEmpty : ARCHIVE_COPY.pickerLoading;
  } else if (festivals.length === 0) liveMessage = isLoading ? 'Loading festivals' : loadError ? '' : 'No festivals yet.';
  else if (groups.length === 0) liveMessage = `No festival matches "${q}".`;
  else liveMessage = q ? countText(matchCount) : '';

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery('');
      setView('active');
      viewChanged.current = false;
    }
  };

  // A search that matched nothing carries its query into the archive; the plain row starts clean.
  const openPast = (keepQuery = false) => {
    if (!keepQuery) setQuery('');
    viewChanged.current = true;
    setView('past');
    // Refetch on every open so a festival archived while the tab stayed open appears; the cached list stays on screen meanwhile.
    void loadArchivedFestivals().catch(() => {});
  };

  const handleChoose = async (id: string) => {
    handleOpenChange(false);
    // The dialog closes at once, so the trigger carries the busy state until the new festival is in.
    setSwitching(true);
    try {
      await selectFestival(id);
    } catch (err) {
      toastError(err, "Couldn't switch festival. Try again.");
    } finally {
      setSwitching(false);
    }
  };

  // Same pattern as DetailPanel's set share: native sheet first, clipboard as the fallback.
  const handleShare = async (f: Festival & { slug: string }) => {
    const url = buildFestivalPageUrl(f.slug, window.location.origin, 'share-festival');
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (typeof nav.share === 'function') {
      try {
        await nav.share({ title: f.name, text: FESTIVAL_SHARE_COPY.text(f.name), url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(FESTIVAL_SHARE_COPY.copied, 'success');
    } catch {
      toast(FESTIVAL_SHARE_COPY.failed, 'error');
    }
  };

  const renderRow = (f: Festival, followable: boolean) => {
    const dates = formatFestivalDateRange(f.startDate, f.endDate);
    const isCurrent = f.id === currentFestival?.id;
    const button = (
      <button
        type="button"
        data-testid={`festival-option-${f.id}`}
        aria-current={isCurrent ? 'true' : undefined}
        onClick={() => void handleChoose(f.id)}
        className={cn(
          'flex w-full min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 min-h-[52px] text-left cursor-pointer',
          'hover:bg-bg-input focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
        )}
      >
        <span className="min-w-0 flex-1">
          <span title={f.name} className="line-clamp-2 break-words text-sm font-semibold text-text-primary">{f.name}</span>
          {dates && <span className="block truncate text-xs text-text-muted">{dates}</span>}
          {f.location && <span className="block truncate text-xs text-text-muted">{f.location}</span>}
          {/* 'Set times' is the normal case and says nothing: only the exceptions get a chip. */}
          {f.scheduleProgress && f.scheduleProgress !== 'times' && festivalStatus(f) !== 'past' && (
            <span
              data-testid={`festival-progress-${f.id}`}
              className="mt-1 inline-block rounded-full border border-border px-2 py-0.5 text-xs font-medium text-text-secondary"
            >
              {DISCOVER_COPY.scheduleProgress[f.scheduleProgress]}
            </span>
          )}
        </span>
        {isCurrent && (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-aqua text-[var(--text-on-light-accent)]">
            <Check className="w-4 h-4" strokeWidth={3} aria-hidden="true" />
          </span>
        )}
      </button>
    );
    const slug = f.slug;
    return (
      <div key={f.id} className="flex items-center gap-2">
        {button}
        {/* Follow comes before share so the share icons line up in one right-hand column. */}
        {followable && <FollowButton festivalId={f.id} festivalName={f.name} size="sm" quiet />}
        {slug && (
          <button
            type="button"
            aria-label={FESTIVAL_SHARE_COPY.a11y(f.name)}
            onClick={() => void handleShare({ ...f, slug })}
            data-testid={`festival-share-${f.id}`}
            className={cn(
              'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary cursor-pointer',
              'hover:bg-bg-input hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
            )}
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };

  const name = currentFestival?.name;
  // A failed refresh over a cached list keeps the list and says so, like the Past view.
  const retryLoad = (
    <div role="alert" className="space-y-2 text-sm text-text-muted">
      <p>{loadError}</p>
      <Button variant="secondary" size="sm" isLoading={isLoading} loadingLabel="Retrying…" onClick={() => void loadFestivals().catch(() => {})}>
        {RETRY_LABEL}
      </Button>
    </div>
  );
  return (
    <>
      <button
        type="button"
        data-testid="festival-select"
        data-festival-id={currentFestival?.id ?? ''}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={name ? `Festival: ${name}. Change festival` : 'Choose a festival'}
        aria-busy={switching || undefined}
        onClick={() => setOpen(true)}
        className={cn(
          'festival-select inline-flex items-center gap-2',
          'min-h-[44px] py-2 pl-3.5 pr-3 bg-bg-card border border-border rounded-full',
          'text-text-primary text-sm font-semibold cursor-pointer',
          'max-w-[min(220px,calc(100vw-160px))] sm:max-w-[min(340px,40vw)]',
          'backdrop-blur-[8px] transition-[scale] duration-(--duration-med) ease-(--ease-out) press-scale',
          'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
        )}
      >
        {switching ? (
          <span className="truncate">Switching…</span>
        ) : name ? (
          <span className="truncate">{name}</span>
        ) : isLoading ? (
          <span className="inline-flex" aria-hidden="true">
            <Skeleton className="h-5 w-32 rounded" />
          </span>
        ) : (
          <span className="truncate">Choose a festival</span>
        )}
        <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange} title="Choose a festival">
        <p role="status" className="sr-only" data-testid="festival-picker-live">{liveMessage}</p>
        {view === 'past' ? (
          <section data-testid="festival-past-view">
            <button
              type="button"
              ref={backRef}
              data-testid="festival-past-back"
              onClick={() => {
                setQuery('');
                setView('active');
              }}
              className={cn(
                'mb-1 flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-sm font-semibold text-text-secondary cursor-pointer',
                'hover:bg-bg-input hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
              )}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              {ARCHIVE_COPY.pickerBack}
            </button>
            <h3 className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {ARCHIVE_COPY.pickerSection}
            </h3>
            {showSearch && (
              <Input
                data-autofocus
                variant="search"
                placeholder={ARCHIVE_COPY.searchPast}
                aria-label={ARCHIVE_COPY.searchPast}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
            {archivedError && (
              <div role="alert" className="space-y-2 px-3 text-sm text-text-muted">
                <p>{archivedError}</p>
                <Button variant="secondary" size="sm" isLoading={archivedLoading} loadingLabel="Retrying…" onClick={() => void loadArchivedFestivals().catch(() => {})}>
                  {RETRY_LABEL}
                </Button>
              </div>
            )}
            {archivedFestivals.length > 0 ? (
              archivedMatches.length > 0 ? (
                archivedMatches.map((f) => renderRow(f, false))
              ) : (
                <p className="px-3 text-sm text-text-muted">{`No past festival matches "${query.trim()}".`}</p>
              )
            ) : archivedError ? null : archivedLoaded ? (
              <p className="px-3 text-sm text-text-muted">{ARCHIVE_COPY.pickerEmpty}</p>
            ) : (
              <>
                <p role="status" className="sr-only">Loading past festivals…</p>
                <div className="space-y-2" aria-hidden="true">
                  {[0, 1].map((i) => (
                    <Skeleton key={i} className="h-[52px] rounded-lg" />
                  ))}
                </div>
              </>
            )}
          </section>
        ) : (
          <>
            {showSearch && (
              <Input
                data-autofocus
                variant="search"
                placeholder="Search festivals"
                aria-label="Search festivals"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
            {festivals.length > 0 && loadError && retryLoad}
            {festivals.length === 0 ? (
              isLoading ? (
                <>
                  <p role="status" className="sr-only">Loading festivals…</p>
                  <div className="space-y-2" aria-hidden="true">
                    {[0, 1, 2].map((i) => (
                      <Skeleton key={i} className="h-[52px] rounded-lg" />
                    ))}
                  </div>
                </>
              ) : loadError ? (
                retryLoad
              ) : (
                <p className="text-sm text-text-muted">No festivals yet.</p>
              )
            ) : groups.length === 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-text-muted">{`No festival matches "${query.trim()}".`}</p>
                <Button variant="secondary" size="sm" onClick={() => openPast(true)}>
                  {ARCHIVE_COPY.searchPast}
                </Button>
              </div>
            ) : (
              groups.map((group) => (
                <section key={group.key}>
                  <h3 className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    {group.heading}
                  </h3>
                  {group.items.map((f) => renderRow(f, group.followable))}
                </section>
              ))
            )}
            <button
              type="button"
              ref={pastOpenRef}
              data-testid="festival-past-open"
              onClick={() => openPast()}
              className={cn(
                'mt-1 flex w-full min-h-[52px] items-center gap-3 rounded-lg border-t border-border px-3 py-2 text-left cursor-pointer',
                'hover:bg-bg-input focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
              )}
            >
              <Archive className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-text-primary">{ARCHIVE_COPY.pickerSection}</span>
                <span className="block text-xs text-text-muted">{ARCHIVE_COPY.pickerSectionHint}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
            </button>
          </>
        )}
      </Dialog>
    </>
  );
}
