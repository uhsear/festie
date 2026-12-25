import { useSyncExternalStore } from 'react';
import { Alert, Platform, type AlertButton, type AlertOptions } from 'react-native';

export type AskKind = 'primary' | 'danger' | 'secondary' | 'quiet';

export interface AskButton {
  label: string;
  kind: AskKind;
  onPress?: () => void;
}

export interface Question {
  title: string;
  message?: string;
  /** In the order they are drawn: Cancel then the act for two, the act first and Cancel last for three. */
  buttons: AskButton[];
  /** What the scrim and Back do. Without it they do nothing. */
  onDismiss?: () => void;
}

/** iOS shows no second Modal while one is on its way out, so what comes next waits this long. */
export const MODAL_LEAVE_MS = 400;

type Host = symbol;
let hosts: Host[] = [];
let waiting: Question[] = [];
/** Cards and hosts whose Modal is still on its way out. No question shows meanwhile. */
let leaving = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function arrange(given: AlertButton[]): AskButton[] {
  const cancel = given.find((b) => b.style === 'cancel');
  const acts = given.filter((b) => b !== cancel);
  const draw = (b: AlertButton, kind: AskKind): AskButton => ({
    label: b.text ?? 'OK',
    kind: b.style === 'destructive' ? 'danger' : kind,
    onPress: b.onPress ? () => b.onPress?.() : undefined,
  });
  if (given.length === 1) return [draw(given[0]!, 'primary')];
  if (given.length === 2) {
    const no = cancel ?? acts[0]!;
    return [draw(no, 'quiet'), draw(given.find((b) => b !== no)!, 'primary')];
  }
  const first = acts.find((b) => b.isPreferred) ?? acts[0]!;
  return [
    draw(first, 'primary'),
    ...acts.filter((b) => b !== first).map((b) => draw(b, 'secondary')),
    ...(cancel ? [draw(cancel, 'quiet')] : []),
  ];
}

function dismissOf(given: AlertButton[], options?: AlertOptions): Question['onDismiss'] {
  const cancel = given.find((b) => b.style === 'cancel');
  if (options?.cancelable) return () => (options.onDismiss ? options.onDismiss() : cancel?.onPress?.());
  const only = cancel ?? (given.length === 1 ? given[0] : undefined);
  return only ? () => only.onPress?.() : undefined;
}

/**
 * Asks a question on the house card. It has the shape of `Alert.alert`. One question shows at a time and the next one
 * waits. The open sheet or dialog draws it, else the host at the root. Without a host the system draws it.
 */
export function ask(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
  if (hosts.length === 0 && leaving === 0) {
    Alert.alert(title, message, buttons, options);
    return;
  }
  const given = buttons?.length ? buttons : [{ text: 'OK' }];
  waiting = [...waiting, { title, message, buttons: arrange(given), onDismiss: dismissOf(given, options) }];
  emit();
}

/** Shows no question until a Modal has left. Without a host the ones that wait then go to the system. */
function letModalLeave() {
  leaving += 1;
  emit();
  setTimeout(() => {
    leaving -= 1;
    if (leaving > 0) return;
    if (hosts.length > 0) return emit();
    const left = waiting;
    waiting = [];
    left.forEach(toSystem);
  }, MODAL_LEAVE_MS);
}

/**
 * Takes the question away, then runs what the user chose. The buttons stay on the card while it fades out, so a second
 * tap does nothing. The next question waits until the card has left, else that tap would answer it unread.
 */
export function answer(question: Question, run?: () => void): void {
  if (waiting[0] !== question) return;
  waiting = waiting.slice(1);
  letModalLeave();
  if (!run) return;
  // The chosen act often opens the next sheet or dialog.
  if (Platform.OS === 'ios') setTimeout(run, MODAL_LEAVE_MS);
  else run();
}

/** Adds a host. The one that came last draws. Returns the way out. */
export function addHost(host: Host): () => void {
  hosts = [...hosts, host];
  emit();
  return () => {
    hosts = hosts.filter((h) => h !== host);
    letModalLeave();
  };
}

function toSystem({ title, message, buttons, onDismiss }: Question) {
  ask(
    title,
    message,
    buttons.map((b) => ({ text: b.label, onPress: b.onPress, style: b.kind === 'quiet' ? 'cancel' : b.kind === 'danger' ? 'destructive' : 'default' })),
    onDismiss && { cancelable: true, onDismiss },
  );
}

export function questionFor(host: Host): Question | null {
  return leaving > 0 || hosts.at(-1) !== host ? null : (waiting[0] ?? null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useQuestion(host: Host): Question | null {
  return useSyncExternalStore(subscribe, () => questionFor(host));
}
