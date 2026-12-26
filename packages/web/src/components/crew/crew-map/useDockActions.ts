// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useNavigate } from '@tanstack/react-router';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { FestivalSet } from '@festie/shared/types';
import { locationPromptCopy, type MapPlace, type PursueTarget } from '@festie/shared/utils';
import type { DockAction, MapView } from '@festie/shared/utils/mapDock';
import { useToast } from '../../../lib/toastContext';

interface MapActs {
  sets: readonly FestivalSet[];
  open: (view: MapView) => void;
  guide: (target: PursueTarget) => void;
  /** Starts the position, or starts it again. */
  ask: () => void;
  /** A meeting point where the person stands. */
  placeAt: () => void;
  meetHere: (place: MapPlace) => void;
  saveMap: () => void;
}

/** The one switch over what a tap in the dock does. */
export function useDockActions({ sets, open, guide, ask, placeAt, meetHere, saveMap }: MapActs): (act: DockAction) => void {
  const navigate = useNavigate();
  const { toast } = useToast();
  return (act) => {
    switch (act.do) {
      case 'view':
        return open(act.view);
      case 'set': {
        const set = sets.find((s) => s.id === act.setId);
        return set && useUIStore.getState().setDetailSet(set);
      }
      case 'guide':
        return guide(act.target);
      case 'directions':
        window.open(`https://maps.google.com/?q=${act.coord.latitude},${act.coord.longitude}`, '_blank', 'noopener,noreferrer');
        return;
      case 'meet-here':
        return meetHere(act.place);
      case 'use-my-spot':
        return placeAt();
      case 'locate':
        return ask();
      case 'open-settings':
        // No page can open the browser's settings. Ask again, and say where the switch is.
        toast(locationPromptCopy('denied'), 'info', 6000);
        return ask();
      case 'share-spot':
        return void navigate({ to: '/crew', search: { tab: 'find' } });
      case 'stop-sharing':
        return useLiveLocationStore.getState().endShare('user');
      case 'sign-in':
        return void navigate({ to: '/login', search: { next: '/map' } });
      case 'add-crew':
        return void navigate({ to: '/crew' });
      case 'wrap':
        return void navigate({ to: '/wrap' });
      case 'save-map':
        return saveMap();
      // The dock does these two itself: a push with its own answer, and a phone link.
      case 'nudge':
      case 'call-911':
        return;
    }
  };
}
