// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { MutableRefObject } from 'react';
import { formatStaleness } from '@festie/shared/utils';

// Shared types + injection-safe popup DOM helpers for the CrewMap per-concern
// hooks (crew-map/). Extracted verbatim from CrewMap.tsx so every marker layer
// builds popups the same way — via createElement + textContent, never setHTML.

// The subset of the maplibre-gl module we use. v6 is ESM-only and has no default
// export, so the runtime value is the import namespace itself; this models just
// the constructors we touch (the test mock mirrors the same named shape).
export type MapLibre = {
  Map: typeof import('maplibre-gl').Map;
  Marker: typeof import('maplibre-gl').Marker;
  Popup: typeof import('maplibre-gl').Popup;
  NavigationControl: typeof import('maplibre-gl').NavigationControl;
  LngLatBounds: typeof import('maplibre-gl').LngLatBounds;
};

type GlMap = import('maplibre-gl').Map;
export type GlMarker = import('maplibre-gl').Marker;
export type MapRefObject = MutableRefObject<GlMap | null>;
export type GlRefObject = MutableRefObject<MapLibre | null>;
export type MapStatus = 'pending' | 'ready' | 'error';

// Popups are built with DOM APIs (createElement + textContent) and handed to
// MapLibre via `setDOMContent`, so user/server text is never parsed as HTML —
// the browser escapes it for us.

/** A <strong> title element with text set safely via textContent. */
export function titleEl(text: string, className?: string): HTMLElement {
  const strong = document.createElement('strong');
  if (className) strong.className = className;
  strong.textContent = text;
  return strong;
}

/** A subtitle line: <span class="festie-map-sub">text</span> preceded by a <br/>. */
export function subEl(text: string): HTMLElement {
  const span = document.createElement('span');
  span.className = 'festie-map-sub';
  span.textContent = text;
  return span;
}

/** Assemble popup children into a container fragment-equivalent <div>. */
export function popupContent(nodes: (Node | null)[]): HTMLElement {
  const root = document.createElement('div');
  let first = true;
  for (const n of nodes) {
    if (!n) continue;
    if (!first) root.appendChild(document.createElement('br'));
    root.appendChild(n);
    first = false;
  }
  return root;
}

/**
 * Make a marker element a button. Without `onSelect` (authoring) it adds no listener, so a tap
 * still reaches the map click. MapLibre opens a marker's popup from the click that reaches the map,
 * so pass `popupMarker` to let the click through; the key path, which MapLibre does not wire, toggles it.
 */
export function asMarkerButton(el: HTMLElement, onSelect?: () => void, popupMarker?: GlMarker): void {
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  if (!onSelect) return;
  el.addEventListener('click', (e) => {
    if (!popupMarker) e.stopPropagation();
    onSelect();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    popupMarker?.togglePopup();
    onSelect();
  });
}

// "as of 5m ago" → "5m ago" so we can render the honest "Live · 5m ago" copy.
export function relAge(serverAt: string): string {
  return formatStaleness(serverAt).replace(/^as of /, '');
}
