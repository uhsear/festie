import { pluralize } from '../utils/format';

/** What is unsaved, when the editor can tell. */
export interface UnsavedWork {
  count?: number;
  /** The thing being edited, for example the name of the festival. */
  name?: string;
}

/** The one question before an editor with unsaved work closes, on web and phone. */
export const LEAVE_COPY = {
  title: 'Discard changes?',
  body: ({ count = 0, name = '' }: UnsavedWork = {}): string => {
    const what = count > 0 ? pluralize(count, 'change') : 'Your changes';
    return `${what}${name.trim() ? ` in ${name.trim()}` : ''} ${count === 1 ? 'is' : 'are'} not saved.`;
  },
  stay: 'Keep editing',
  discard: 'Discard',
} as const;
