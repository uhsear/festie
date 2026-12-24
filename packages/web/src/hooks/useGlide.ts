import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Slides one selected mark between the items of a switch or tab strip.
 *
 * The track takes `relative isolate` and holds `<span className="glide-thumb …" aria-hidden="true" />` with the mark's
 * fill as its first child. The selected item carries `data-glide-on` and keeps its own fill for forced colours: the CSS
 * hides that fill once the track is placed. Only a change of `activeKey` slides. The first placement, a resize and a
 * larger text size snap. Not for multi-select chips.
 */
export function useGlide(trackRef: RefObject<HTMLElement | null>, activeKey: string | number | null) {
  const placed = useRef<{ thumb?: HTMLElement; key?: string | number | null; box?: string }>({});

  // On every render, because a new badge or label can move the selected item without a change of key.
  useLayoutEffect(() => {
    const track = trackRef.current;
    const thumb = track?.querySelector<HTMLElement>(':scope > .glide-thumb');
    if (!track || !thumb) return;
    const item = track.querySelector<HTMLElement>(':scope > [data-glide-on]');
    if (!item) {
      delete track.dataset.glideReady;
      placed.current = {};
      return;
    }
    track.dataset.glideReady = '';

    const place = () => {
      // Not offsetWidth and offsetHeight, which round: a 46.5px chip would get a 47px mark.
      const { width, height, borderRadius } = getComputedStyle(item);
      // offsetLeft rounds too. Half a pixel past the last item would make a rail that fits scroll.
      const room = parseFloat(getComputedStyle(track).width) - 2 * track.clientLeft - parseFloat(width);
      const x = Math.min(item.offsetLeft, room);
      const y = item.offsetTop;
      const last = placed.current;
      const box = `${x} ${y} ${width} ${height}`;
      const slides = last.thumb === thumb && last.key !== activeKey;
      placed.current = { thumb, key: activeKey, box };
      // The observer also reports once when it starts. Touching the thumb then would cut the slide short.
      if (last.thumb === thumb && last.box === box) return;
      thumb.style.transition = slides ? '' : 'none';
      Object.assign(thumb.style, { width, height, borderRadius });
      thumb.style.transform = `translate(${x}px, ${y}px)`;
    };
    place();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(place);
    observer.observe(track);
    observer.observe(item);
    return () => observer.disconnect();
  });
}
