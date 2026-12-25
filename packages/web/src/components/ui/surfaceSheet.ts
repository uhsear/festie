import { surfaceBase } from './surface';

/** An offer: actions, a list, a code. At the bottom, and a 420px card in the middle from lg up. */
export const surfaceSheet = `${surfaceBase} inset-x-0 bottom-0 flex max-h-[calc(100dvh-1.5rem)] flex-col rounded-t-xl border-t lg:inset-x-auto lg:top-1/2 lg:bottom-auto lg:left-1/2 lg:w-[min(420px,calc(100vw-2rem))] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-xl lg:border lg:shadow-[0_12px_40px_var(--color-shade-8)]`;
