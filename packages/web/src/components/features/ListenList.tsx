import { ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FestivalDay, FestivalSet } from '@festie/shared/types';
import { buildListenList, listenListText } from '@festie/shared/utils';
import Button from '../ui/Button';
import { useToast } from '../../lib/toastContext';
import { ArtistNameButton } from './ArtistName';

interface Props {
  /** The sets to list, for example every set the viewer picked. */
  sets: FestivalSet[];
  days: FestivalDay[];
  festivalName: string;
  separator?: string;
}

/** "Listen before you go": picks by day with Spotify artist links and Copy as text. Link-outs only, no Spotify sign-in. */
export default function ListenList({ sets, days, festivalName, separator }: Props) {
  const { toast } = useToast();
  // The rows wait for the first open: most visits never open the section.
  const [opened, setOpened] = useState(false);
  const list = useMemo(() => buildListenList(sets, days, separator), [sets, days, separator]);
  if (list.length === 0) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(listenListText(festivalName, list));
      toast('List copied', 'success');
    } catch {
      toast("Couldn't copy the list. Try again.", 'error');
    }
  };

  return (
    <details
      className="group mb-4 rounded-lg border border-border bg-bg-card px-4"
      onToggle={(e) => {
        if (e.currentTarget.open) setOpened(true);
      }}
    >
      <summary className="min-h-11 flex items-center justify-between text-sm font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua">
        Listen before you go
        <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {opened && (
        <div className="pb-3">
          {list.map((day) => (
            <div key={day.label} className="mb-3">
              <h3 className="text-xs uppercase tracking-[var(--letter-spacing-caps)] text-text-secondary font-semibold mb-1">
                {day.label}
              </h3>
              <ul>
                {day.rows.map((row) => (
                  <li key={row.setId} className="flex items-center gap-2 min-h-11 text-sm">
                    <span className="flex-1 min-w-0 break-words [overflow-wrap:anywhere] line-clamp-2">
                      <ArtistNameButton name={row.name} />
                    </span>
                    {row.spotifyUrl && (
                      <a
                        href={row.spotifyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center px-2 text-accent-aqua underline"
                        aria-label={`Open ${row.name} in Spotify`}
                      >
                        Spotify ↗
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <Button variant="secondary" size="sm" type="button" onClick={handleCopy}>
            Copy as text
          </Button>
        </div>
      )}
    </details>
  );
}
