// Runs useNoticeScroll as a plain function: the ref is a list that counts its scrolls, and the effect runs at once.
import { useNoticeScroll } from '../components/admin/useNoticeScroll';

const h = vi.hoisted(() => ({ scrollTo: vi.fn(), speak: vi.fn() }));
vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useRef: () => ({ current: { scrollTo: h.scrollTo } }),
  useEffect: (run: () => void) => run(),
}));
vi.mock('react-native', () => ({ AccessibilityInfo: { announceForAccessibility: h.speak }, Platform: { OS: 'ios' } }));

type Args = Parameters<typeof useNoticeScroll>;

describe('useNoticeScroll', () => {
  it.each<[string, Args[0], Args[1], number]>([
    ['a result', { text: 'Saved.' }, undefined, 1],
    ['a result that keeps the place', { text: 'Saved.', keepPosition: true }, undefined, 0],
    ['a result on a screen that keeps the place', { text: 'Saved.' }, { keepPosition: true }, 0],
    ['an error on a screen that keeps the place', { text: 'Failed.', error: true }, { keepPosition: true }, 1],
  ])('speaks %s, and scrolls to it only when it should', (_name, notice, opts, scrolls) => {
    vi.clearAllMocks();
    useNoticeScroll(notice, opts);
    expect(h.speak).toHaveBeenCalledWith(notice!.text);
    expect(h.scrollTo).toHaveBeenCalledTimes(scrolls);
  });
});
