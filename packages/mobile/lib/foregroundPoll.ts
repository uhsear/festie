import { AppState } from 'react-native';

/**
 * Runs `run` now and then every `intervalMs`, but only while the app is in the
 * foreground. Backgrounding stops the timer. Returning to `active` runs `run`
 * once and restarts the timer, so a feed catches up after a long pause.
 * Call the returned function to stop everything (screen blur or unmount).
 */
export function startForegroundPoll(run: () => void, intervalMs: number): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const start = () => {
    if (timer) return;
    run();
    timer = setInterval(run, intervalMs);
  };
  // 'unknown' is the pre-init state on some platforms: poll rather than stay silent.
  if (AppState.currentState === 'active' || AppState.currentState === 'unknown') start();
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') start();
    else stop();
  });
  return () => {
    stop();
    sub.remove();
  };
}
