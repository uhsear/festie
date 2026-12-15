import { useEffect, useState } from 'react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { fetchSharingStatus, resetShareLinks, type SharingStatus } from '@festie/shared/services/sharing';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { buildPublicScheduleUrl } from '@festie/shared/utils';
import { Globe, ExternalLink } from 'lucide-react';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Switch from '../ui/Switch';
import { Card } from '../ui/Card';

/** Opt-in switch for the public schedule page (off by default), plus the reset for every share link. */
export default function PublicScheduleSection() {
  const { toast } = useToast();
  const user = useAuthStore((s) => s.user);
  const setPublicSchedule = useAuthStore((s) => s.setPublicSchedule);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<SharingStatus | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [statusFailed, setStatusFailed] = useState(false);
  const [statusTry, setStatusTry] = useState(0);

  const on = user?.publicSchedule === true;

  // Runs on mount and after each toggle (the toggle changes `on`).
  useEffect(() => {
    if (!on) {
      setStatus(null);
      setStatusFailed(false);
      return;
    }
    setStatusFailed(false);
    let cancelled = false;
    fetchSharingStatus()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch((err) => {
        console.error('Could not load sharing status', err);
        if (!cancelled) setStatusFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [on, statusTry]);

  if (!user) return null;
  const url = buildPublicScheduleUrl(user.username, window.location.origin);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const toggle = async (next: boolean) => {
    setSaving(true);
    try {
      await setPublicSchedule(next);
      toast(next ? ACCOUNT_COPY.publicScheduleOn : ACCOUNT_COPY.publicScheduleOff, 'success');
    } catch (err) {
      toast(mapErrorToUserMessage(err, "Couldn't update your public schedule page. Try again."), 'error');
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("Couldn't copy the link. Select it and copy it yourself.", 'error');
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: 'My Festie picks', url });
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        toast("Couldn't open the share sheet. Copy the link instead.", 'error');
      }
    }
  };

  const reset = async () => {
    setResetting(true);
    try {
      await resetShareLinks();
      setConfirmOpen(false);
      toast('Done. Your old links no longer work. Share picks makes a new one.', 'success');
    } catch {
      toast("Couldn't reset your links. Check your connection and try again.", 'error');
    } finally {
      setResetting(false);
    }
  };

  const festivalName = status?.publicFestival?.name;

  return (
    <Card variant="section" className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2">
            <Globe className="w-4 h-4" aria-hidden="true" />
            Public schedule page
          </h3>
          <p id="public-schedule-hint" className="text-xs text-text-muted">
            {ACCOUNT_COPY.publicScheduleHint}
          </p>
        </div>
        <Switch
          checked={on}
          onChange={toggle}
          label="Public schedule page"
          describedBy={offlineMode ? `public-schedule-hint ${ACCOUNT_COPY.offlineNoteId}` : 'public-schedule-hint'}
          disabled={saving || offlineMode}
        />
      </div>
      {on && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-full flex-1 truncate text-xs sm:min-w-0 text-accent-aqua" data-testid="public-schedule-url">
              {url}
            </code>
            <Button variant="secondary" size="sm" onClick={copy}>
              {copied ? ACCOUNT_COPY.copied : ACCOUNT_COPY.copy}
            </Button>
            <span role="status" className="sr-only">{copied ? ACCOUNT_COPY.copied : ''}</span>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-md border border-border px-3 min-h-11 gap-1 text-sm text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
            >
              Open
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only"> {ACCOUNT_COPY.newTabSr}</span>
            </a>
            {canShare && (
              <Button variant="secondary" size="sm" onClick={share}>
                Share
              </Button>
            )}
          </div>
          {statusFailed && (
            <div className="flex items-center justify-between gap-3">
              <p role="alert" className="text-xs text-text-danger">
                {ACCOUNT_COPY.publicFestivalFailed}
              </p>
              <Button variant="ghost" size="sm" className="min-h-[44px]" onClick={() => setStatusTry((n) => n + 1)}>
                {ACCOUNT_COPY.tryAgain}
              </Button>
            </div>
          )}
          {status && (
            <p className="text-xs text-text-muted" data-testid="public-schedule-festival">
              {festivalName
                ? `Shows your picks for ${festivalName}. To share another festival, use Share picks on that festival's Picks.`
                : 'Join a festival and pick a set to fill this page.'}
            </p>
          )}
        </>
      )}
      <div className="space-y-1">
        <Button variant="secondary" size="sm" disabled={offlineMode} aria-describedby={offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined} onClick={() => setConfirmOpen(true)}>
          Reset my share links
        </Button>
        <p className="text-xs text-text-muted">
          Stops every picks link and calendar subscription you've shared. Your public schedule page is not affected; turn it off above.
        </p>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Reset all your share links?"
        description="Every picks link and calendar subscription you've sent stops working right away. Anyone who has one will need a new link from you. Calendars you subscribed will stop updating; subscribe again from Picks › Add to calendar."
        confirmLabel="Reset links"
        destructive
        busy={resetting}
        onConfirm={reset}
      />
    </Card>
  );
}
