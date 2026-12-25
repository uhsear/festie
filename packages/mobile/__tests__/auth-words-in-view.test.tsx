// The words of a mistake stay above the open keyboard on every screen before the app.
import { useEffect, type ComponentProps, type ReactElement } from 'react';
import type { HostInstance, ScrollViewInstance } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AuthField from '../components/AuthField';
import { useWordsInView } from '../hooks/useWordsInView';
import { read } from './read-source';

const h = vi.hoisted(() => ({ on: {} as Record<string, () => void>, keyboardTop: null as number | null, state: false, fieldTop: null as number | null }));

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useCallback: (run: unknown) => run,
  useRef: (current: unknown) => ({ current }),
  useEffect: (run: () => void) => run(),
  useState: () => [h.state, (next: boolean) => (h.state = next)],
}));
vi.mock('react-native', () => ({
  View: 'View',
  TextInput: {
    State: {
      currentlyFocusedInput: () =>
        h.fieldTop === null ? null : { measureLayout: (_content: unknown, done: (...at: number[]) => void) => done(0, h.fieldTop!, 288, 48) },
    },
  },
  Keyboard: {
    addListener: (name: string, run: () => void) => {
      h.on[name] = run;
      return { remove: () => {} };
    },
    isVisible: () => h.keyboardTop !== null,
    metrics: () => (h.keyboardTop === null ? undefined : { screenY: h.keyboardTop }),
  },
}));
vi.mock('../components/TextField', () => ({ default: 'TextField' }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../hooks/useTokens', () => ({ useTokens: () => ({ spacing: { 2: 8 } }) }));

beforeEach(() => {
  h.keyboardTop = null;
  h.state = false;
  h.fieldTop = null;
});

/** A form in a window, with the words at `y` of its content. It scrolls no further than its content, as on the phone. */
function useForm({ window, y, height, content }: { window: number; y: number; height: number; content: number }) {
  const view = { offset: 0, room: window, moves: 0 };
  const scroll = {
    getInnerViewRef: () => ({}),
    measureInWindow: (done: (...at: number[]) => void) => done(0, 0, 320, view.room),
    scrollTo: ({ y: to }: { y: number }) => {
      view.moves += 1;
      view.offset = Math.min(to, Math.max(0, content - view.room));
    },
  };
  const words = {
    measureLayout: (_content: unknown, done: (...at: number[]) => void) => done(0, y, 288, height),
    measureInWindow: (done: (...at: number[]) => void) => done(16, y - view.offset, 288, height),
  } as unknown as HostInstance;
  const { scrollRef, ...hook } = useWordsInView();
  useEffect(() => {
    scrollRef.current = scroll as unknown as ScrollViewInstance;
  });
  return {
    view,
    words,
    ...hook,
    top: () => y - view.offset,
    bottom: () => y + height - view.offset,
    openKeyboard: (keyboard: number) => {
      h.keyboardTop = window - keyboard;
      h.on.keyboardDidShow!();
      // Android gives the form its new height after the event.
      view.room = window - keyboard;
      hook.show();
    },
    closeKeyboard: () => {
      h.keyboardTop = null;
      view.room = window;
    },
  };
}

describe('the words of a mistake and the keyboard', () => {
  it.each([
    ['320 x 568', { window: 568, y: 590, height: 60, content: 850 }, 297],
    ['320 x 568 with large text', { window: 568, y: 760, height: 118, content: 1180 }, 297],
    ['375 x 667', { window: 667, y: 560, height: 60, content: 830 }, 304],
    ['375 x 667 with large text', { window: 667, y: 700, height: 96, content: 1100 }, 304],
    ['a form that ends with its words', { window: 568, y: 500, height: 60, content: 568 }, 297],
  ])('on %s the whole notice stands above the keyboard', (_name, size, keyboard) => {
    const f = useForm(size);
    f.wordsRef(f.words);
    f.openKeyboard(keyboard);
    expect(f.bottom()).toBeLessThanOrEqual(size.window - keyboard);
    expect(f.top()).toBeGreaterThanOrEqual(0);
  });

  it('shows words that come while the keyboard is open', () => {
    const f = useForm({ window: 667, y: 560, height: 60, content: 830 });
    f.openKeyboard(304);
    expect(f.view.moves).toBe(0);
    f.wordsRef(f.words);
    expect(f.bottom()).toBeLessThanOrEqual(363);
  });

  it('keeps the new words when the old ones go after they came', () => {
    const f = useForm({ window: 667, y: 560, height: 60, content: 830 });
    const oldGoes = f.wordsRef(Object.create(f.words) as HostInstance) as () => void;
    f.wordsRef(f.words);
    oldGoes();
    f.openKeyboard(304);
    expect(f.bottom()).toBeLessThanOrEqual(363);
  });

  it('counts the keyboard before the form gets its new height', () => {
    const f = useForm({ window: 667, y: 560, height: 60, content: 1200 });
    f.wordsRef(f.words);
    h.keyboardTop = 363;
    h.on.keyboardDidShow!();
    expect(f.bottom()).toBeLessThanOrEqual(363);
  });

  it('starts with the first line when the words are higher than the room', () => {
    const f = useForm({ window: 568, y: 700, height: 400, content: 1400 });
    f.wordsRef(f.words);
    f.openKeyboard(297);
    expect(f.top()).toBe(0);
  });

  it('keeps the field in use in view when the words stand far below it', () => {
    const f = useForm({ window: 568, y: 900, height: 60, content: 1200 });
    f.wordsRef(f.words);
    h.fieldTop = 260;
    f.openKeyboard(297);
    expect(260 - f.view.offset).toBeGreaterThanOrEqual(0);
    expect(260 + 48 - f.view.offset).toBeLessThanOrEqual(568 - 297);
  });

  it('does not move a form whose words are in view', () => {
    const f = useForm({ window: 844, y: 300, height: 60, content: 900 });
    f.wordsRef(f.words);
    f.openKeyboard(335);
    expect(f.view.moves).toBe(0);
  });

  it('after the keyboard it goes back to the top only where the words are in view too', () => {
    const tall = useForm({ window: 844, y: 560, height: 60, content: 900 });
    tall.wordsRef(tall.words);
    tall.openKeyboard(335);
    expect(tall.view.offset).toBeGreaterThan(0);
    tall.closeKeyboard();
    tall.goHome();
    expect(tall.view.offset).toBe(0);

    const small = useForm({ window: 568, y: 590, height: 60, content: 850 });
    small.wordsRef(small.words);
    small.openKeyboard(297);
    small.closeKeyboard();
    small.goHome();
    expect(small.bottom()).toBeLessThanOrEqual(568);
    expect(small.top()).toBeGreaterThanOrEqual(0);
  });
});

describe('a field that lost the focus with the keyboard', () => {
  it.each([
    ['goes back to the top where its words are in view', { window: 844, y: 560, height: 60, content: 1200 }, 335, true],
    ['keeps its words in view on a small phone', { window: 568, y: 590, height: 60, content: 850 }, 297, false],
  ])('%s', (_name, size, keyboard, top) => {
    const f = useForm(size);
    const blur = f.wordsRef(f.words) as () => void;
    f.openKeyboard(keyboard);
    blur();
    f.closeKeyboard();
    f.goHome();
    expect(f.view.offset === 0).toBe(top);
    expect(f.top()).toBeGreaterThanOrEqual(0);
    expect(f.bottom()).toBeLessThanOrEqual(size.window);
  });
});

describe('AuthField', () => {
  const wordsRef = () => {};
  const draw = (props: Partial<ComponentProps<typeof AuthField>> = {}) =>
    (AuthField({ label: 'Password', wordsRef, ...props }) as ReactElement<{ ref?: unknown; collapsable: boolean; onFocus: () => void; onBlur: () => void }>).props;

  it('follows its own mistake only while it is in use', () => {
    const props = { error: 'Enter your password.' };
    expect(draw(props).ref).toBeUndefined();
    draw(props).onFocus();
    expect(draw(props).ref).toBe(wordsRef);
    expect(draw(props).collapsable).toBe(false);
    expect(draw().ref).toBeUndefined();
    draw(props).onBlur();
    expect(draw(props).ref).toBeUndefined();
  });
});

describe('the five forms', () => {
  it.each(['app/(auth)/login.tsx', 'app/(auth)/register.tsx', 'app/(auth)/complete-signup.tsx', 'app/(auth)/forgot-password.tsx', 'app/reset-password.tsx'])(
    '%s keeps the words of its fields and of its notice in view',
    (name) => {
      const src = read(name);
      expect(src).toMatch(/<ScrollView\s+ref=\{scrollRef\}\s+onLayout=\{show\}/);
      expect(src.match(/wordsRef=\{wordsRef\}/g)).toHaveLength(src.match(/<Auth(Field|Notice)\b/g)!.length);
    },
  );

  it('sign in shows the words of a failed sign-in once, and the password field in focus says them too', () => {
    const src = read('app/(auth)/login.tsx');
    expect(src.match(/\{error\}/g)).toHaveLength(1);
    const password = src.slice(src.indexOf('testID="login-password-input"'), src.indexOf('<AuthNotice'));
    expect(password).toContain("accessibilityHint={invalidField === 'password' ? (error ?? undefined) : undefined}");
  });

  it('sign in keeps a mistake in view when the keyboard closes, of the server or under a field', () => {
    const src = read('app/(auth)/login.tsx');
    expect(src).toMatch(/if \(error \|\| fieldError\) goHome\(\);\s+else scrollRef\.current\?\.scrollTo/);
    expect(src).toContain('[error, fieldError, goHome, reduceMotion, scrollRef]');
  });

  it('a failed sign-in is told to VoiceOver by the screen and to TalkBack by the notice', () => {
    expect(read('app/(auth)/login.tsx')).toContain('useAnnounceIos(error ?? fieldError?.message, attempt);');
    expect(read('components/AuthNotice.tsx')).toMatch(/<View ref=\{wordsRef\}[^>]*accessibilityLiveRegion="assertive"/);
  });

  // The same words would not appear, scroll or be spoken again.
  it.each([
    ['app/(auth)/login.tsx', 'setError'],
    ['app/(auth)/register.tsx', 'setError'],
    ['app/(auth)/complete-signup.tsx', 'setFormError'],
    ['app/(auth)/forgot-password.tsx', 'setError'],
    ['app/reset-password.tsx', 'setError'],
  ])('%s takes the old notice away before it asks the server again', (name, clear) => {
    const src = read(name).replace(/\r\n/g, '\n');
    const beforeTry = src.slice(0, src.search(/\n {4}try \{/));
    expect(beforeTry.slice(beforeTry.lastIndexOf('return;'))).toContain(`${clear}(null);`);
  });
});
