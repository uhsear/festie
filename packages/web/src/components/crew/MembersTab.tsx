import React, { useState } from 'react';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import { dangerOutline } from '../ui/dangerOutline';
import EmptyState from '../ui/EmptyState';
import MyDaysCard from './MyDaysCard';
import MemberDayChips from './MemberDayChips';
import MemberSafetyMenu from './MemberSafetyMenu';
import { useFestivalStore } from '@festie/shared/stores';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { Users, UserPlus, Crown, ChevronDown, Trash2, LogOut } from 'lucide-react';
import { memberAvatarUrl, memberCountLabel, memberIsOwner, crewMemberHandle, crewMemberLabel } from '@festie/shared/utils';
import type { CrewMember, FestivalDay } from '@festie/shared/types';

export interface MembersTabProps {
  members: CrewMember[];
  ownerId: string | undefined;
  isAdmin: boolean;
  adminAddBusy: boolean;
  onForceAdd: () => void;
  isOwner: boolean;
  currentUserId: string;
  onTransferOwnership: (member: CrewMember) => void;
  /** Owner-only kick. Optional so non-owner views can omit it. */
  onKick?: (member: CrewMember) => void;
  /** Opens the leave flow (every member). Omit to hide the Membership area. */
  onLeaveCrew?: () => void;
  /** Opens the delete confirm (owner only). Omit to hide the Danger zone. */
  onDeleteCrew?: () => void;
  maxMembers?: number;
  /** Archived festival: owner manage actions (make owner, remove) hide. */
  readOnly?: boolean;
  /** The crew's festival is over (or archived): the day question hides and day answers read in the past tense. */
  ended?: boolean;
  /** Rows between the member list and Membership (invite, totem, photos). */
  tail?: React.ReactNode;
}

const NO_DAYS: FestivalDay[] = [];

export default function MembersTab({
  members,
  ownerId,
  isAdmin,
  adminAddBusy,
  onForceAdd,
  isOwner,
  currentUserId,
  onTransferOwnership,
  onKick,
  onLeaveCrew,
  onDeleteCrew,
  maxMembers,
  readOnly = false,
  ended = false,
  tail,
}: MembersTabProps) {
  const [managingId, setManagingId] = useState<string | null>(null);
  const crewFestivalId = useCrewStore((s) => s.activeCrew?.festivalId);
  const crewId = useCrewStore((s) => s.activeCrew?.id);
  // Day answers are positional, so they only map onto the crew's own festival's days.
  const festivalDays = useFestivalStore((s) => (s.currentFestival?.id === crewFestivalId ? s.days : NO_DAYS));
  return (
    <div className="page-panes space-y-1.5 lg:space-y-0">
      <div className="space-y-1.5">
      {isAdmin && (
        <div className="py-1.5 px-2 rounded-md border border-border bg-bg-card flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs text-text-secondary">
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span className="font-semibold">Admin only</span>
          </div>
          <Button variant="secondary" onClick={onForceAdd} disabled={adminAddBusy} className="!py-1 !px-2.5 text-xs">
            {adminAddBusy ? 'Adding…' : 'Add member'}
          </Button>
        </div>
      )}
      {members.length > 0 ? (
        <>
        <div className="flex items-baseline justify-between pb-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Who is in</h3>
          <span className="text-xs text-text-secondary">{memberCountLabel(members.length, maxMembers)}</span>
        </div>
        <div className="space-y-0.5">
          {members.map((m) => {
            const rowIsOwner = memberIsOwner(m, ownerId);
            const canManage = isOwner && !readOnly && !rowIsOwner && m.userId !== currentUserId;
            const canKick = canManage && !!onKick;
            const displayName = crewMemberLabel(m);
            const handle = crewMemberHandle(m);
            const open = managingId === m.userId;
            return (
              <div key={m.userId}>
                <div className="crew-member-row relative min-h-14 py-2 px-2.5 rounded-md bg-bg-card border border-glass-border flex flex-wrap items-center gap-2.5">
                  <Avatar name={displayName} image={memberAvatarUrl(m)} size="sm" decorative />
                  {/* Sized by the name, so a long name moves the buttons down instead of breaking. The cap (avatar plus gap) keeps it beside the avatar. */}
                  <div className="flex-auto min-w-[5rem] max-w-[calc(100%-2.625rem)]">
                    <div className="flex items-baseline gap-1 font-semibold text-text-primary" title={displayName}>
                      <span className="min-w-0 line-clamp-2 break-words">{displayName}</span>
                      {m.userId === currentUserId && <span className="shrink-0 font-normal text-text-secondary">(you)</span>}
                    </div>
                    {handle && <p className="text-xs text-text-secondary truncate">{handle}</p>}
                    <MemberDayChips userId={m.userId} name={displayName} days={festivalDays} past={readOnly || ended} />
                  </div>
                  {rowIsOwner && (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-text-secondary">
                      <Crown className="w-4 h-4" aria-hidden="true" /> Owner
                    </span>
                  )}
                  {m.userId !== currentUserId && (canManage || crewId) && (
                    <div className="ml-auto flex shrink-0 items-center gap-2.5">
                      {canManage && (
                        <Button
                          variant="secondary"
                          onClick={() => setManagingId(open ? null : m.userId)}
                          aria-expanded={open}
                          aria-controls={`member-actions-${m.userId}`}
                          aria-label={`Manage ${displayName}`}
                          className="min-h-11 text-xs"
                        >
                          Manage
                          <ChevronDown
                            className={`w-4 h-4 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
                            aria-hidden="true"
                          />
                        </Button>
                      )}
                      {crewId && (
                        <MemberSafetyMenu crewId={crewId} userId={m.userId} displayName={displayName} />
                      )}
                    </div>
                  )}
                </div>
                {canManage && open && (
                  <div
                    id={`member-actions-${m.userId}`}
                    role="group"
                    aria-label={`Manage ${displayName}`}
                    className="flex flex-wrap gap-2 px-2.5 pb-2 pt-1.5"
                  >
                    <Button variant="secondary" className="min-h-11 text-xs" onClick={() => onTransferOwnership(m)}>
                      Make owner
                    </Button>
                    {canKick && (
                      <Button variant="danger" className="min-h-11 text-xs" onClick={() => onKick!(m)}>
                        Remove from crew
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </>
      ) : (
        <EmptyState
          icon={<Users className="w-12 h-12" aria-hidden="true" />}
          title="No members yet"
          description="Share the invite link — friends appear here the moment they join."
        />
      )}
      </div>
      <div className="space-y-1.5">
      {members.length > 0 && !ended && <MyDaysCard currentUserId={currentUserId} />}
      {tail}
      {onLeaveCrew && (
        <section aria-labelledby="crew-membership-heading" className="mt-6 pt-4 border-t border-border space-y-2">
          <h3 id="crew-membership-heading" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Membership
          </h3>
          <Button variant="secondary" onClick={onLeaveCrew} className={`min-h-11 text-sm ${dangerOutline}`}>
            <LogOut className="w-4 h-4" aria-hidden="true" /> Leave crew…
          </Button>
        </section>
      )}
      {isOwner && onDeleteCrew && (
        <section aria-labelledby="crew-danger-heading" className="mt-4 pt-4 border-t border-border space-y-2">
          <h3 id="crew-danger-heading" className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Danger zone
          </h3>
          <Button variant="secondary" onClick={onDeleteCrew} className={`min-h-11 text-sm ${dangerOutline}`}>
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete crew…
          </Button>
          <p className="text-xs text-text-muted">Deletes the crew for everyone.</p>
        </section>
      )}
      </div>
    </div>
  );
}
