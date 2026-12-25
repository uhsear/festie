/**
 * The button table for web and mobile. Shape is a pill on both apps; an icon button is round.
 *
 * - primary: filled aqua, the one main action of a view.
 * - secondary: aqua outline, the second action.
 * - quiet: soft grey pill for everything else. With a danger tone its words are red.
 * - danger: filled coral-strong, SOS and the confirm of a destructive act only.
 * - ghost: old name, draws quiet.
 * - utility: old name, draws quiet.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'ghost' | 'utility';

/** In px. `lg` is for the last row of a sheet, dock, dialog or form and for the one main action of a page. */
export const buttonSize = {
  md: { height: 44, side: 16, text: 14, icon: 16 },
  lg: { height: 52, side: 18, text: 16, icon: 20 },
} as const;

/** In px. `floating` is the size over a map or a picture. */
export const iconButton = { size: 44, floating: 48, icon: 20 } as const;
