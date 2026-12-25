import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImageDown } from 'lucide-react';
import { selectMyPicks, useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { fetchPrintableSchedule } from '@festie/shared/services';
import { COPY } from '@festie/shared/constants';
import {
  SCHEDULE_IMAGE_LAYOUT,
  buildScheduleImageModel,
  defaultScheduleImageDay,
  scheduleImageFilename,
} from '@festie/shared/utils';
import type { ScheduleImageFormat } from '@festie/shared/utils';
import { onePoster } from '@festie/shared/utils/dayPoster';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import LockscreenPanel, { GROUP_LABEL, optionClass, WhatIsSaved, previewWidth, type DayChoice } from './LockscreenPanel';
import ScheduleImagePoster from './ScheduleImagePoster';
import { captureAndShareImage } from '../../lib/shareImage';
import { useToast } from '../../lib/toastContext';
import Select from '../ui/Select';

const FORMATS: Array<{ value: ScheduleImageFormat; label: string }> = [
  { value: 'story', label: 'Story' },
  { value: 'lockscreen', label: 'Lock screen' },
  { value: 'print', label: 'Print' },
];
const HAS_TIME = /^\d{1,2}:\d{2}$/;
// Print shape: print only the full-size poster copy, scaled to the A4 page width (210 mm = 794 CSS px = 0.64 x 1240).
const PRINT_CSS = `.festie-print-poster{display:none}
@media print{@page{size:A4 portrait;margin:0}
body>*:not(.festie-print-poster){display:none!important}
.festie-print-poster{display:block;width:210mm;height:297mm;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.festie-print-poster>div{transform:scale(0.64);transform-origin:top left}}`;

/** "Save image" chooser: story or lock-screen poster for one day, plus the printable HTML page. */
export default function ScheduleImageDialog() {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ScheduleImageFormat>('lockscreen');
  // One choice for every shape: a change of shape must not change the day.
  const [dayChoice, setDayChoice] = useState<DayChoice>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [printBusy, setPrintBusy] = useState(false);
  const posterRef = useRef<HTMLDivElement>(null);
  const { toast, toastError } = useToast();
  const festival = useFestivalStore((s) => s.currentFestival);
  const profile = useFestivalStore((s) => s.currentProfile);
  const sets = useFestivalStore((s) => s.sets);
  const stages = useFestivalStore((s) => s.stages);
  const days = useFestivalStore((s) => s.days);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  // A guest has no profile: the picks on this device draw the image just the same.
  const picks = useFestivalStore(selectMyPicks) ?? undefined;
  // The display name, for "Maya's picks". Never the login name: an image travels further than the crew.
  const owner = useAuthStore((s) => s.user?.name);

  const timedDays = useMemo(
    () => new Set(sets.filter((s) => picks?.[s.id] && HAS_TIME.test(s.startTime ?? '')).map((s) => s.dayIndex ?? 0)),
    [sets, picks],
  );
  const defaultDay = defaultScheduleImageDay({ sets, picks, selectedDay, days, nowMs, timeZone: festival?.timeZone });
  // "All days" is for the lock screen only: a Story and a print page show one day.
  const dayIndex = typeof dayChoice === 'number' && timedDays.has(dayChoice) ? dayChoice : defaultDay;
  // Picks of this day with a TBA time cannot be drawn; say how many were left off.
  const untimedCount = useMemo(
    () => sets.filter((s) => picks?.[s.id] && (s.dayIndex ?? 0) === dayIndex && !HAS_TIME.test(s.startTime ?? '')).length,
    [sets, picks, dayIndex],
  );

  const model = useMemo(
    () =>
      festival && dayIndex !== null
        ? buildScheduleImageModel({ festival, sets, stages, days, picks, dayIndex, format, owner })
        : null,
    [festival, sets, stages, days, picks, dayIndex, format, owner],
  );
  // The lock screen has its own panel and picture.
  const input = model && format !== 'lockscreen' ? model.poster : null;
  // The layout can take longer than a tap may wait, so the choice shows first, with the last picture beside it.
  const drawnInput = useDeferredValue(input);
  const drawn = useMemo(() => (drawnInput ? onePoster(drawnInput) : null), [drawnInput]);
  /** The picture on screen is not yet the one that was asked for, so it must not be saved or printed. */
  const drawing = drawnInput !== input;

  if (!festival) return null;
  const layout = SCHEDULE_IMAGE_LAYOUT[format];
  // A picture of the other shape does not fit this preview.
  const poster = drawnInput?.format === format ? drawn : null;
  const previewW = previewWidth(240, SCHEDULE_IMAGE_LAYOUT.story);
  const scale = previewW / layout.width;
  const shapeGroup = (
    <div className="space-y-2">
      <span id="schedule-image-shape" className={GROUP_LABEL}>
        Shape
      </span>
      <div role="group" aria-labelledby="schedule-image-shape" className="flex flex-wrap gap-2">
        {FORMATS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={format === f.value}
            className={optionClass(format === f.value)}
            onClick={() => setFormat(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
  // Option labels reuse the model's day label so the picker matches the image.
  const dayLabels = days.map((_, i) =>
    buildScheduleImageModel({ festival, sets: [], stages, days, picks, dayIndex: i, format }).dayLabel,
  );
  const dayCount = Math.max(days.length, ...[...timedDays].map((d) => d + 1));

  const save = async () => {
    if (!posterRef.current || !model || drawing) return;
    setBusy(true);
    try {
      const result = await captureAndShareImage(posterRef.current, {
        width: layout.width,
        height: layout.height,
        filename: scheduleImageFilename(festival.name, model.dayLabel, format),
        title: `${festival.name} ${model.dayLabel}`,
      });
      if (result === 'downloaded') toast('Image saved to your downloads.', 'success');
    } catch (err) {
      toastError(err, "Couldn't make the image. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const downloadPrintable = async () => {
    if (!profile) return;
    setPrintBusy(true);
    try {
      const html = await fetchPrintableSchedule(festival.id, profile.id);
      const slug = festival.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'festival';
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `festie-${slug}-schedule.html` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('Printable page saved to your downloads.', 'success');
    } catch (err) {
      toastError(err, "Couldn't download the printable page. Try again.");
    } finally {
      setPrintBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        type="button"
        onClick={() => {
          setNowMs(Date.now());
          setOpen(true);
        }}
      >
        <ImageDown className="w-4 h-4" aria-hidden="true" />
        {COPY.picks.saveImage}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Save your picks as an image"
        description={
          format === 'lockscreen'
            ? 'Pick a shape and a day.'
            : "One day per image. If your picks don't all fit, Must See picks come first."
        }
        wide
      >
        {format === 'lockscreen' ? (
          <LockscreenPanel initialMode="picks" lead={shapeGroup} day={[dayChoice, setDayChoice]} />
        ) : input && dayIndex !== null ? (
          // Phones: the day, the preview and Save first, options below. From md up: options left, preview right.
          <div className="flex flex-col gap-4 md:grid md:grid-cols-[minmax(0,1fr)_240px] md:gap-6">
            <div className="order-2 space-y-4 md:order-1">
              {shapeGroup}
              {untimedCount > 0 && (
                <p className="text-xs text-text-muted">
                  {untimedCount === 1
                    ? '1 pick has no set time yet and is not drawn.'
                    : `${untimedCount} picks have no set time yet and are not drawn.`}
                </p>
              )}
            </div>
            <div className="order-1 min-w-0 space-y-4 md:order-2 md:sticky md:top-0 md:self-start">
              <label className="flex items-center gap-2 text-sm text-text-secondary">
                Day
                <Select value={dayIndex} onChange={(e) => setDayChoice(Number(e.target.value))} className="min-w-0 w-auto pl-2 pr-8">
                  {Array.from({ length: dayCount }, (_, i) => (
                    <option key={i} value={i} disabled={!timedDays.has(i)}>
                      {dayLabels[i] ?? `Day ${i + 1}`}
                      {timedDays.has(i) ? '' : ' (no timed picks)'}
                    </option>
                  ))}
                </Select>
              </label>
              {/* One box as tall as a Story for every shape, so the Save button does not jump when Story and Print differ in height. */}
              <div
                className="flex items-start justify-center"
                style={{ minHeight: Math.round((SCHEDULE_IMAGE_LAYOUT.story.height * previewW) / SCHEDULE_IMAGE_LAYOUT.story.width) }}
              >
                <div
                  aria-hidden="true"
                  className="overflow-hidden rounded-lg border border-border pointer-events-none"
                  style={{ width: previewW, height: layout.height * scale }}
                >
                  <div
                    style={{ width: layout.width, height: layout.height, transform: `scale(${scale})`, transformOrigin: 'top left' }}
                  >
                    <div ref={posterRef}>{poster && <ScheduleImagePoster model={poster} />}</div>
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <WhatIsSaved shape={format === 'print' ? 'Print' : 'Story'} day={input.day} />
                {format === 'print' ? (
                  <>
                    <Button variant="primary" size="sm" type="button" fullWidth onClick={() => window.print()} disabled={drawing}>
                      Print
                    </Button>
                    <style>{PRINT_CSS}</style>
                    {createPortal(
                      <div className="festie-print-poster" aria-hidden="true">
                        {poster && <ScheduleImagePoster model={poster} />}
                      </div>,
                      document.body,
                    )}
                  </>
                ) : (
                  <Button variant="primary" size="sm" type="button" fullWidth onClick={save} disabled={drawing} isLoading={busy} loadingLabel="Making image…">
                    Save image
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {shapeGroup}
            <p className="text-sm text-text-secondary">
              {Object.keys(picks ?? {}).length
                ? 'None of your picks have a set time yet, so there is nothing to draw.'
                : 'You have no picks yet.'}
            </p>
          </div>
        )}
        {profile && (
          <div className="space-y-2">
            <Button variant="secondary" size="sm" type="button" fullWidth onClick={downloadPrintable} isLoading={printBusy}>
              {COPY.picks.printable}
            </Button>
            <p className="text-xs text-text-muted">
              A web page with your picks and your crew&apos;s schedules, ready to print.
            </p>
          </div>
        )}
      </Dialog>
    </>
  );
}
