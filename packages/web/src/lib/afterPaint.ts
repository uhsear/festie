/**
 * Runs `run` once the browser has painted the frame that shows the change made just before. A hidden page paints no
 * frames, so there it runs at once. Returns a function that cancels a run that is still waiting.
 */
export function afterPaint(run: () => void): () => void {
  if (document.hidden) {
    run();
    return () => {};
  }
  let timer: number | undefined;
  const frame = window.requestAnimationFrame(() => {
    timer = window.setTimeout(run);
  });
  return () => {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
}
