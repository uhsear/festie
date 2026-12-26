import { useEffect, useEffectEvent, useRef } from 'react';
import { goneTitle, type MapDockInput, type MapDockModel, type MapView } from '../utils/mapDock';

/** The open card of one thing, and how guideTargets() names it. */
const KEY_OF = { stage: 'stage', place: 'amenity', friend: 'peer', meet: 'mp' } as const;

interface GoneCardInput {
  view: MapView;
  model: MapDockModel;
  input: MapDockInput;
  crewId: string | null | undefined;
  /** Tells the person why the card closed. */
  say: (title: string) => void;
  close: () => void;
}

/**
 * Closes the map card of a thing that went away, and says why: a place was removed, an SOS ended. The one rule for phone
 * and web. Import it by its own path; it is not in the barrel, so the start of the web app never loads it.
 */
export function useGoneCard({ view, model, input, crewId, say, close }: GoneCardInput): void {
  const openKey = view.kind in KEY_OF ? `${KEY_OF[view.kind as keyof typeof KEY_OF]}:${(view as { id: string }).id}` : null;
  const openCall = view.kind === 'friend' && input.sos.some((s) => s.userId === view.id);
  const openLive = view.kind === 'friend' && input.peers.some((p) => p.userId === view.id);
  const cardTitle = model.card?.title;
  const was = useRef<{ key: string; name: string; call: boolean; crewId: typeof crewId } | null>(null);
  const tell = useEffectEvent((key: string, name: string) => say(goneTitle(input, key, name)));
  const shut = useEffectEvent(close);
  useEffect(() => {
    const before = was.current?.key === openKey ? was.current : null;
    const gone = view.kind !== 'rest' && model.view.kind === 'rest';
    was.current = openKey && cardTitle && !gone ? { key: openKey, name: before?.name ?? cardTitle, call: openCall, crewId } : null;
    // Of another crew nobody knows whether an SOS is over, so its card closes without a word.
    if (before?.crewId && before.crewId !== crewId) {
      was.current = null;
      return shut();
    }
    if (before?.call && !openCall) tell(before.key.replace('peer:', 'sos:'), before.name);
    else if (before && gone) tell(before.key, before.name);
    // Without the call the card would go on about a friend who perhaps never shared. Who shares is a friend again.
    if (gone || (before?.call && !openCall && !openLive)) shut();
  }, [view, model.view, openKey, openCall, openLive, cardTitle, crewId]);
}
