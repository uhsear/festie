import { memo } from 'react';
import type { FestivalSet, LineupEntry, Priority } from '@festie/shared/types';
import { useMyNote, useMyPick, useMyReminder, useOtherPicks } from '@festie/shared/hooks';
import { useInterest } from '@festie/shared/hooks/useInterest';
import SetCardMobile from '../SetCardMobile';

// The per-card values (own pick, note, reminder, crew picks, interest mark) are read here, by selector, so a
// pick re-renders the row it changes. The list's renderItem stays the same function across picks, and the
// other rows are not even asked to render.

interface SetRowProps {
  set: FestivalSet;
  b2bSeparator?: string;
  stageName: string;
  stageColor: string;
  hasConflict: boolean;
  clashLabel?: string;
  onPickChange: (setId: string, priority: Priority | null) => void;
  onOpenSet: (setId: string) => void;
  onListenSet: (setId: string) => void;
}

export const SetRow = memo(function SetRow({
  set,
  b2bSeparator,
  stageName,
  stageColor,
  hasConflict,
  clashLabel,
  onPickChange,
  onOpenSet,
  onListenSet,
}: SetRowProps) {
  const myPick = useMyPick(set.id);
  const hasNote = !!useMyNote(set.id);
  const reminderMinutes = useMyReminder(set.id);
  const friendProfiles = useOtherPicks(set.id);
  return (
    <SetCardMobile
      set={set}
      b2bSeparator={b2bSeparator}
      onListen={() => onListenSet(set.id)}
      stageName={stageName}
      stageColor={stageColor}
      myPick={myPick}
      friendProfiles={friendProfiles}
      hasConflict={hasConflict}
      clashLabel={clashLabel}
      hasNote={hasNote}
      reminderMinutes={reminderMinutes}
      onPickChange={(priority) => onPickChange(set.id, priority)}
      onPress={() => onOpenSet(set.id)}
    />
  );
});

interface EntryRowProps {
  entry: LineupEntry;
  set: FestivalSet;
  name: string;
  b2bSeparator?: string;
  stageName: string;
  stageColor: string;
  onEntryPick: (entry: LineupEntry, name: string, priority: Priority | null) => void;
  onOpenEntry: (entry: LineupEntry, name: string) => void;
}

/** An announced act with no set yet: the same card, picked through the act's interest mark. */
export const EntryRow = memo(function EntryRow({
  entry,
  set,
  name,
  b2bSeparator,
  stageName,
  stageColor,
  onEntryPick,
  onOpenEntry,
}: EntryRowProps) {
  const { mark } = useInterest(entry.id);
  return (
    <SetCardMobile
      set={set}
      b2bSeparator={b2bSeparator}
      stageName={stageName}
      stageColor={stageColor}
      myPick={mark ? (mark.priority ?? 'want-to-see') : null}
      onPickChange={(priority) => onEntryPick(entry, name, priority)}
      onPress={() => onOpenEntry(entry, name)}
    />
  );
});
