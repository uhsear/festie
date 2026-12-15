/** Copy for edits made offline that the server refused because the festival is archived. */
export const ARCHIVED_SYNC_COPY = {
  /** Used when the festival's name is not in the loaded lists. */
  unknownFestival: 'This festival',
  /** One notice per festival; `count` is how many queued changes were dropped. */
  notice: (festivalName: string, count: number) =>
    `${festivalName} is archived. ${count} ${count === 1 ? 'change made offline was' : 'changes made offline were'} not saved.`,
} as const;
