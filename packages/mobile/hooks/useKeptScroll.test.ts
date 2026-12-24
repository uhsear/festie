import { describe, expect, it, vi } from 'vitest';
import { useKeptScroll as keptScroll, type SectionPlaces } from './useKeptScroll';

vi.mock('react', () => ({ useRef: (v: unknown) => ({ current: v }) }));

const VIEWPORT = 600;

/** One mount of a section: the kept places outlive it, as the ref in the crew screen does. */
function mount(places: { current: SectionPlaces }, section: 'members' | 'money' = 'money') {
  const scrollTo = vi.fn();
  const { release, handlers } = keptScroll(places, section, scrollTo);
  const scrolled = (y: number, content: number) =>
    ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: content }, layoutMeasurement: { width: 390, height: VIEWPORT } } }) as never;
  const scroll = (y: number, content = 3000) => handlers.onScroll(scrolled(y, content));
  return {
    scrollTo,
    release,
    layout: () => handlers.onLayout({ nativeEvent: { layout: { height: VIEWPORT } } } as never),
    content: (height: number) => handlers.onContentSizeChange(390, height),
    touch: () => handlers.onTouchStart(),
    scroll,
    drag: (y: number) => {
      handlers.onTouchStart();
      scroll(y);
    },
    glide: scroll,
  };
}

describe('useKeptScroll', () => {
  it('puts a section back where it was left, whichever of the two sizes comes first', () => {
    const places = { current: {} };
    const first = mount(places);
    first.layout();
    first.content(3000);
    expect(first.scrollTo).not.toHaveBeenCalled();
    first.drag(700);
    first.glide(812.5);

    const again = mount(places);
    again.layout();
    again.content(3000);
    expect(again.scrollTo.mock.calls).toEqual([[812.5]]);

    const contentFirst = mount(places);
    contentFirst.content(3000);
    contentFirst.layout();
    expect(contentFirst.scrollTo.mock.calls).toEqual([[812.5]]);
  });

  it('comes back to where the app itself scrolled, with no drag or glide', () => {
    const places = { current: {} };
    const section = mount(places);
    section.layout();
    section.content(3000);
    section.drag(200);
    section.release();
    section.scroll(500);
    section.scroll(1100);

    const again = mount(places);
    again.layout();
    again.content(3000);
    expect(again.scrollTo.mock.calls).toEqual([[1100]]);
  });

  it('does not take a scroll event from before the return as the new place', () => {
    const places = { current: { money: 812 } };
    const section = mount(places);
    section.layout();
    section.content(900);
    section.scroll(0, 900);
    expect(places.current.money).toBe(812);
    section.content(3000);
    expect(section.scrollTo.mock.calls).toEqual([[812]]);
  });

  it('keeps one place per section', () => {
    const places = { current: { money: 812 } };
    const members = mount(places, 'members');
    members.layout();
    members.content(3000);
    expect(members.scrollTo).not.toHaveBeenCalled();
    members.drag(90);
    expect(places.current).toEqual({ money: 812, members: 90 });
  });

  it('waits until the content is tall enough, and scrolls only once', () => {
    const section = mount({ current: { money: 812 } });
    section.layout();
    section.content(900);
    expect(section.scrollTo).not.toHaveBeenCalled();
    section.content(1412);
    section.content(2000);
    expect(section.scrollTo.mock.calls).toEqual([[812]]);
  });

  it.each(['touch', 'release'] as const)('stays put after a %s, also when the content grows later', (how) => {
    const places = { current: { money: 812 } };
    const section = mount(places);
    section.layout();
    section.content(900);
    section[how]();
    section.content(3000);
    expect(section.scrollTo).not.toHaveBeenCalled();
    expect(places.current.money).toBe(0);
  });

  it('comes back to the new end when a closed form made the section shorter', () => {
    const places = { current: {} };
    const section = mount(places);
    section.layout();
    section.content(3000);
    section.drag(2000);
    section.content(1000);

    const again = mount(places);
    again.layout();
    again.content(1000);
    expect(again.scrollTo.mock.calls).toEqual([[400]]);
  });

  it('does not keep the iOS bounce past either end', () => {
    const places: { current: SectionPlaces } = { current: {} };
    const section = mount(places);
    section.drag(-80);
    expect(places.current.money).toBe(0);
    section.drag(2460);
    expect(places.current.money).toBe(2400);
  });
});
