// Loaded on demand by ui/WavingFlag, so the first script carries the still mark only.
import { FESTIE_MARK_PATH } from '@festie/shared/brand/festieMark';
import { breeze, compileFlag, flagFrame } from '@festie/shared/brand/festieFlagWave';

const FLAG = compileFlag(FESTIE_MARK_PATH);
// shortcut: the flag stands still again after a minute, raise it if a wait can last longer
const WAVE_MS = 60_000;

/** Waves the path of the mark while something loads. Returns the stop. */
export function waveFlag(path: SVGPathElement): () => void {
  let start: number | undefined;
  let frame = requestAnimationFrame(function draw(now) {
    start ??= now;
    const over = now - start > WAVE_MS;
    path.setAttribute('d', over ? FESTIE_MARK_PATH : flagFrame(FLAG, ...breeze(now - start)));
    if (!over) frame = requestAnimationFrame(draw);
  });
  return () => cancelAnimationFrame(frame);
}
