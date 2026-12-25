import { surfaceBase } from './surface';

/** A menu under its button. Below sm it stands at the bottom, like a sheet. */
export const surfaceMenu = `${surfaceBase} inset-x-0 bottom-0 max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-t-xl border-t sm:inset-x-auto sm:bottom-auto sm:max-h-[calc(100dvh-5.5rem)] sm:w-80 sm:rounded-xl sm:border shadow-[0_12px_40px_var(--color-shade-8)]`;
