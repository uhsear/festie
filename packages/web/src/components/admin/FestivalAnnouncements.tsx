import React, { useCallback, useEffect, useRef, useState } from 'react';
import { announcementsApi } from '@festie/shared/services/announcements';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import type { FestivalScope } from '@festie/shared/services/festivalAdmin';
import { ANNOUNCEMENT_COPY as COPY } from '@festie/shared/constants/announcementCopy';
import { ANNOUNCEMENT_SCREENS, announcementStatus } from '@festie/shared/utils/announcements';
import type { AdminAnnouncement, AnnouncementScreen, AnnouncementSeverity } from '@festie/shared/types/announcement';

import { useToast } from '../../lib/toastContext';
import { INPUT_CLASS } from './adminStyles';
import ConfirmDialog from '../ui/ConfirmDialog';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';

interface Props {
  festivalId: string;
  festivalName: string;
  /** `manage` is an owner of the festival's organization: a banner, urgent never, a push only when `pushAllowed`. */
  scope?: FestivalScope;
  /** A verified organization's announcement also pushes. */
  pushAllowed?: boolean;
}

const TITLE_MAX = 80;
const BODY_MAX = 200;
const SEVERITIES: AnnouncementSeverity[] = ['info', 'urgent'];
const BANNER_MS = 24 * 60 * 60 * 1000;
// A scheduled time this close to now goes out almost at once, so it asks for the same confirmation as Send now.
const SOON_MS = 5 * 60_000;

/** The next whole minute of local time, in the value format of a datetime-local input. */
const localMinValue = () => {
  const d = new Date(Math.ceil(Date.now() / 60_000) * 60_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const buttonClass =
  'px-3 py-1.5 rounded-md bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 disabled:opacity-50 transition-colors text-sm font-medium min-h-11';

export default function FestivalAnnouncements({ festivalId, festivalName, scope = 'admin', pushAllowed = false }: Props) {
  const organizer = scope === 'manage';
  const [items, setItems] = useState<AdminAnnouncement[]>([]);
  // An organizer gets null while fewer than 20 people joined, so a small festival never shows a head count.
  const [recipients, setRecipients] = useState<number | null>(0);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loaded, setLoaded] = useState(false);
  const itemsRef = useRef<AdminAnnouncement[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState<AnnouncementSeverity>('info');
  const [screen, setScreen] = useState<AnnouncementScreen>('home');
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [sendAtLocal, setSendAtLocal] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [takeDown, setTakeDown] = useState<AdminAnnouncement | null>(null);
  const { toast, toastError } = useToast();

  const reload = useCallback(async () => {
    try {
      setLoadError(null);
      const res = await announcementsApi.adminList(festivalId, scope);
      itemsRef.current = res.announcements ?? [];
      setItems(itemsRef.current);
      setRecipients(res.recipients === undefined ? 0 : res.recipients);
    } catch (err: unknown) {
      setLoadError(err);
      // With no rows the inline EmptyState already says so; the toast covers a failed refresh over a shown list.
      if (itemsRef.current.length > 0) toastError(err, "Couldn't load announcements. Try again.");
    } finally {
      setLoaded(true);
    }
  }, [festivalId, scope, toastError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Why Send is off, said in words: a disabled button explains nothing and cannot take focus.
  const blockReason = loadError
    ? 'Reload the list first.'
    : title.trim() === ''
      ? 'Add a title.'
      : message.trim() === ''
        ? 'Add a message.'
        : when === 'later' && sendAtLocal === ''
          ? 'Pick a send time.'
          : null;
  const canSubmit = !busy && blockReason === null;

  const create = async () => {
    setBusy(true);
    try {
      const sendAt = when === 'later' ? new Date(sendAtLocal).toISOString() : undefined;
      const res = await announcementsApi.create(
        festivalId,
        {
          severity: organizer ? 'info' : severity,
          title: title.trim(),
          body: message.trim(),
          screen,
          ...(sendAt ? { sendAt } : {}),
        },
        scope,
      );
      toast(sendAt ? COPY.scheduled(new Date(sendAt).toLocaleString()) : COPY.queued(res.recipients ?? null), 'success');
      setTitle('');
      setMessage('');
      setSendAtLocal('');
      setConfirmSend(false);
      await reload();
    } catch (err: unknown) {
      setConfirmSend(false);
      toastError(err, "Couldn't create the announcement. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (a: AdminAnnouncement, wasSent: boolean) => {
    setBusy(true);
    try {
      await announcementsApi.cancel(festivalId, a.id, scope);
      toast(wasSent ? COPY.takenDownToast : COPY.cancelledToast, 'success');
      setTakeDown(null);
      await reload();
    } catch (err: unknown) {
      setTakeDown(null);
      toastError(err, "Couldn't cancel the announcement. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (when === 'now' || new Date(sendAtLocal).getTime() - Date.now() < SOON_MS) setConfirmSend(true);
    else void create();
  };

  return (
    <section className="bg-bg-card/60 border border-glass-border rounded-xl p-4 space-y-4">
      <h3 className="type-heading text-text-primary">{COPY.heading}</h3>
      <p className="text-sm text-text-muted">{organizer ? COPY.organizer.intro(festivalName) : COPY.intro(festivalName)}</p>
      <p className="text-sm text-text-muted">
        {organizer ? COPY.organizer.audience(recipients) : COPY.audience(recipients ?? 0)}
      </p>
      {organizer && !pushAllowed && <p className="text-sm text-text-muted">{COPY.organizer.noPush}</p>}

      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label htmlFor="announce-title" className="block text-sm text-text-primary mb-1">
            {COPY.fields.title}
          </label>
          <input
            id="announce-title"
            className={INPUT_CLASS}
            value={title}
            maxLength={TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
          />
          <p className="text-xs text-text-muted mt-1">{COPY.fields.counter(title.length, TITLE_MAX)}</p>
        </div>
        <div>
          <label htmlFor="announce-message" className="block text-sm text-text-primary mb-1">
            {COPY.fields.message}
          </label>
          <textarea
            id="announce-message"
            className={INPUT_CLASS}
            rows={3}
            value={message}
            maxLength={BODY_MAX}
            onChange={(e) => setMessage(e.target.value)}
          />
          <p className="text-xs text-text-muted mt-1">{COPY.fields.counter(message.length, BODY_MAX)}</p>
        </div>
        {!organizer && (
        <fieldset>
          <legend className="text-sm text-text-primary mb-1">{COPY.fields.importance}</legend>
          <div className="flex gap-4">
            {SEVERITIES.map((s) => (
              <label key={s} className="flex items-center gap-2 text-sm text-text-primary min-h-11">
                <input
                  type="radio"
                  name="announce-severity"
                  checked={severity === s}
                  onChange={() => setSeverity(s)}
                />
                {COPY.severityLabels[s]}
              </label>
            ))}
          </div>
        </fieldset>
        )}
        <div>
          <label htmlFor="announce-screen" className="block text-sm text-text-primary mb-1">
            {COPY.fields.opens}
          </label>
          <select
            id="announce-screen"
            className={INPUT_CLASS}
            value={screen}
            onChange={(e) => setScreen(e.target.value as AnnouncementScreen)}
          >
            {ANNOUNCEMENT_SCREENS.map((s) => (
              <option key={s} value={s}>
                {COPY.screenLabels[s]}
              </option>
            ))}
          </select>
        </div>
        <fieldset>
          <legend className="text-sm text-text-primary mb-1">{COPY.fields.when}</legend>
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm text-text-primary min-h-11">
              <input type="radio" name="announce-when" checked={when === 'now'} onChange={() => setWhen('now')} />
              {COPY.whenNow}
            </label>
            <label className="flex items-center gap-2 text-sm text-text-primary min-h-11">
              <input type="radio" name="announce-when" checked={when === 'later'} onChange={() => setWhen('later')} />
              {COPY.whenLater}
            </label>
          </div>
        </fieldset>
        {when === 'later' && (
          <div>
            <label htmlFor="announce-send-at" className="block text-sm text-text-primary mb-1">
              {COPY.fields.sendAtLabel(zone)}
            </label>
            <input
              id="announce-send-at"
              type="datetime-local"
              min={localMinValue()}
              className={INPUT_CLASS}
              value={sendAtLocal}
              onChange={(e) => setSendAtLocal(e.target.value)}
            />
          </div>
        )}
        <button
          type="submit"
          className="px-4 py-1.5 rounded-xl bg-accent-aqua text-[var(--text-on-light-accent)] hover:opacity-90 disabled:opacity-50 transition-colors text-sm font-medium min-h-11"
          disabled={!canSubmit}
          aria-describedby={blockReason ? 'announce-submit-reason' : undefined}
        >
          {when === 'now' ? (organizer ? COPY.organizer.submitNow : COPY.submitNow(recipients ?? 0)) : COPY.submitLater}
        </button>
        {blockReason && (
          <p id="announce-submit-reason" className="text-xs text-text-muted">
            {blockReason}
          </p>
        )}
      </form>

      {!loaded ? (
        <LoadingState label="Loading announcements…" />
      ) : loadError && items.length === 0 ? (
        <EmptyState
          headingLevel={4}
          illustration="loadError"
          title="Couldn't load announcements"
          description={mapErrorToUserMessage(loadError, 'Check your connection, then try again.')}
          cta={{ label: 'Retry', onClick: () => void reload() }}
        />
      ) : items.length === 0 ? (
        <p className="text-sm text-text-muted">{COPY.listEmpty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((a) => {
            const status = announcementStatus(a);
            const whenText = new Date(status === 'sent' && a.sentAt ? a.sentAt : a.sendAt).toLocaleString();
            return (
              <li
                key={a.id}
                className="bg-bg-card/60 border border-glass-border rounded-xl p-3 flex items-center justify-between gap-3"
              >
                <div className="text-sm min-w-0">
                  <p className="text-text-primary break-words">
                    {a.severity === 'urgent' && <span className="text-text-danger">{COPY.urgentTag} · </span>}
                    {a.title}
                  </p>
                  <p className="text-text-muted break-words">{a.body}</p>
                  <p className="text-text-muted">
                    {organizer && status === 'sent' ? COPY.organizer.sentLine(whenText) : COPY.statusLine(status, whenText, a.recipientCount)}
                  </p>
                </div>
                {status === 'scheduled' && (
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy}
                    aria-label={`${COPY.rowCancel}: ${a.title}`}
                    onClick={() => void cancel(a, false)}
                  >
                    {COPY.rowCancel}
                  </button>
                )}
                {status === 'sent' && a.sentAt && Date.now() - Date.parse(a.sentAt) < BANNER_MS && (
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy}
                    aria-label={`${COPY.rowTakeDown}: ${a.title}`}
                    onClick={() => setTakeDown(a)}
                  >
                    {COPY.rowTakeDown}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirmSend}
        onOpenChange={setConfirmSend}
        title={COPY.confirmSend.title}
        description={organizer ? COPY.organizer.confirmText(pushAllowed) : COPY.confirmSend.text(recipients ?? 0)}
        confirmLabel={COPY.confirmSend.confirm}
        cancelLabel={COPY.confirmSend.cancel}
        busy={busy}
        onConfirm={create}
      />
      <ConfirmDialog
        open={!!takeDown}
        onOpenChange={(o) => !o && setTakeDown(null)}
        title={COPY.confirmTakeDown.title}
        description={COPY.confirmTakeDown.text}
        confirmLabel={COPY.confirmTakeDown.confirm}
        cancelLabel={COPY.confirmTakeDown.cancel}
        destructive
        busy={busy}
        onConfirm={() => (takeDown ? cancel(takeDown, true) : undefined)}
      />
    </section>
  );
}
