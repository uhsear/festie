/**
 * One look for every sheet, card and menu: raised ground, one hairline, corner 20.
 * Class strings only, and only those of Dialog, which is in the first script. Sheet and menu are in surfaceSheet.ts.
 */
export const surfaceBase = 'fixed bg-bg-card border-border-edge';

/** A question: a card in the middle at every width, so the keyboard never covers its buttons. It grows from 90 %. */
export const surfaceCard = `${surfaceBase} top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border shadow-[0_12px_40px_var(--color-shade-8)] transition-[scale] duration-(--duration-spatial-med) ease-(--ease-out) starting:scale-90`;

/** Title of a surface: Clash 20. It stops growing at 140 % text. */
export const surfaceTitle = 'type-display-sm break-words text-text-primary [--font-size-20:min(1.25rem,28px)]';

/** One height for all steps, so the last row never moves. It grows with the text, up to the window. */
export const surfaceSteps = 'h-[27.5rem]';
