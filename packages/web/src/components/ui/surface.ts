/**
 * One look for every sheet, card and menu: raised ground, one hairline, corner 20.
 * Class strings only. An import here would pull the drag code of Sheet into the first script with Dialog.
 */
const surfaceBase = 'fixed bg-bg-card border-border-edge';

/** An offer: actions, a list, a code. At the bottom, and a 420px card in the middle from lg up. */
export const surfaceSheet = `${surfaceBase} inset-x-0 bottom-0 flex max-h-[calc(100dvh-1.5rem)] flex-col rounded-t-xl border-t lg:inset-x-auto lg:top-1/2 lg:bottom-auto lg:left-1/2 lg:w-[min(420px,calc(100vw-2rem))] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-xl lg:border lg:shadow-[0_12px_40px_var(--color-shade-8)]`;

/** A question: a card in the middle at every width, so the keyboard never covers its buttons. It grows from 90 %. */
export const surfaceCard = `${surfaceBase} top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border shadow-[0_12px_40px_var(--color-shade-8)] transition-[scale] duration-(--duration-spatial-med) ease-(--ease-out) starting:scale-90`;

/** A menu under its button. Below sm it stands at the bottom, like a sheet. */
export const surfaceMenu = `${surfaceBase} overflow-y-auto overscroll-contain max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[calc(100dvh-1.5rem)] max-sm:rounded-t-xl max-sm:border-t sm:max-h-[calc(100dvh-5.5rem)] sm:w-80 sm:rounded-xl sm:border sm:shadow-[0_12px_40px_var(--color-shade-8)]`;

/** Title of a surface: Clash 20. It stops growing at 140 % text. */
export const surfaceTitle = 'type-display-sm break-words text-text-primary [--font-size-20:min(1.25rem,28px)]';

/** One height for all steps, so the last row never moves. It grows with the text, up to the window. */
export const surfaceSteps = 'h-[27.5rem]';
