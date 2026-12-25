import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import Button, { buttonClasses } from '../ui/Button';
import Notice from '../ui/Notice';
import { AlertTriangle, Megaphone } from 'lucide-react';
import { ANNOUNCEMENT_COPY as COPY } from '@festie/shared/constants';
import { useAnnouncementStore } from '@festie/shared/stores/announcementStore';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { announcementWebPath, pickBannerAnnouncement } from '@festie/shared/utils';
import type { FestivalAnnouncement } from '@festie/shared/types';

/** One announcement. The body clamps to two lines; "Read more" appears only when the text overflows, and expands it in place. */
function AnnouncementNotice({ item: a, onDismiss }: { item: FestivalAnnouncement; onDismiss: () => void }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [a.body, expanded]);

  const urgent = a.severity === 'urgent';
  const kicker = COPY.banner.kicker(a.severity);
  const more = overflows || expanded;

  return (
    <Notice
      role={urgent ? 'alert' : 'group'}
      aria-label={COPY.banner.label(kicker, a.title, a.body)}
      data-testid="announcement-banner"
      sign={urgent ? AlertTriangle : Megaphone}
      tone={urgent ? 'failed' : 'info'}
      title={a.title}
      text={
        <>
          <p>{kicker}</p>
          <p id={id} ref={ref} className={expanded ? '' : 'line-clamp-2'}>
            {a.body}
          </p>
        </>
      }
      action={
        (more || a.screen !== 'home') && (
          <>
            {more && (
              <Button
                type="button"
                variant="utility"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-controls={id}
                data-testid="announcement-banner-more"
              >
                {expanded ? COPY.banner.readLess : COPY.banner.readMore}
              </Button>
            )}
            {a.screen !== 'home' && (
              <Link
                to={announcementWebPath(a.screen)}
                onClick={onDismiss}
                data-testid="announcement-banner-open"
                className={buttonClasses({ variant: 'utility' })}
              >
                {COPY.banner.open}
              </Link>
            )}
          </>
        )
      }
      onClose={onDismiss}
      closeProps={{ label: COPY.banner.dismiss, 'data-testid': 'announcement-banner-close' }}
    />
  );
}

/**
 * Admin announcement ("From Festie"), the first of the shell's notices. Loads when the
 * festival changes and when the tab becomes visible. Dismissal persists per device.
 */
export default function AnnouncementBanner() {
  const festivalId = useFestivalDataStore((s) => s.currentFestivalId);
  const items = useAnnouncementStore((s) => s.items);
  const dismissed = useAnnouncementStore((s) => s.dismissed);
  const load = useAnnouncementStore((s) => s.load);
  const dismiss = useAnnouncementStore((s) => s.dismiss);

  useEffect(() => {
    void load(festivalId);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load(festivalId);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [festivalId, load]);

  const a = pickBannerAnnouncement(items, dismissed);
  // A non-urgent notice goes in an always-mounted status region, filled later, so screen readers announce it.
  if (!a) return <div role="status" />;
  const notice = <AnnouncementNotice key={a.id} item={a} onDismiss={() => dismiss(a.id)} />;
  return a.severity === 'urgent' ? notice : <div role="status">{notice}</div>;
}
