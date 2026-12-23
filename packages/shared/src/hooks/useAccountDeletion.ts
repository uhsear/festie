import { useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '../stores/authStore';
import { useCrewStore } from '../stores/crewStore';
import { ownedCrewsForDeletion, type OwnedCrewHandover } from '../utils/crewManage';
import type { CrewHandoverChoice } from '../types/api';

/**
 * The crew rules of the delete-account form: which owned crews need a new owner, who takes over, and
 * when delete must wait. `open` is the form's own state; each opening starts with no choices and no old failure.
 * The view must not delete while `crewsBlocked` is true, and passes `crewHandover` to `deleteAccount`.
 */
export function useAccountDeletion(open: boolean) {
  const userId = useAuthStore((s) => s.user?.id);
  const crews = useCrewStore((s) => s.crews);
  const loadCrews = useCrewStore((s) => s.loadCrews);
  const [crewsFailed, setCrewsFailed] = useState(false);
  const [crewsLoading, setCrewsLoading] = useState(false);
  // crewId -> chosen new owner; a crew with no entry uses its default (first joiner).
  const [chosenOwners, setChosenOwners] = useState<Record<string, string>>({});

  const fetchCrews = () => {
    setCrewsFailed(false);
    setCrewsLoading(true);
    loadCrews()
      .catch(() => setCrewsFailed(true))
      .finally(() => setCrewsLoading(false));
  };

  // Reset during render, not in an effect: one commit with the old failure makes VoiceOver announce it.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setChosenOwners({});
      setCrewsFailed(false);
    }
  }

  useEffect(() => {
    if (open && crews.length === 0) fetchCrews();
    // Once per open: with crews.length as a dependency, a user with no crews could refetch in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const { handover, soloCount } = useMemo(
    () => (userId ? ownedCrewsForDeletion(crews, userId) : { handover: [], soloCount: 0 }),
    [crews, userId],
  );

  const ownerFor = (h: OwnedCrewHandover) => chosenOwners[h.crew.id] ?? h.defaultOwnerId;
  const chooseOwner = (crewId: string, ownerId: string) =>
    setChosenOwners((prev) => ({ ...prev, [crewId]: ownerId }));
  const crewHandover: CrewHandoverChoice[] = handover.map((h) => ({ crewId: h.crew.id, newOwnerId: ownerFor(h) }));

  // Without the crew list an owner would delete with no choice of who takes over.
  const crewsBlocked = crewsFailed || crewsLoading;

  return { crewsFailed, crewsLoading, crewsBlocked, fetchCrews, handover, soloCount, ownerFor, chooseOwner, crewHandover };
}
