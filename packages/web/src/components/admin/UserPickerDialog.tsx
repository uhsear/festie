import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { fetchAdminUsers, type AdminUserRow } from '@festie/shared/services/admin';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { maskEmail } from '@festie/shared/utils';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import Input from '../ui/Input';
import Sheet from '../ui/Sheet';
import Skeleton from '../ui/Skeleton';

const PAGE_SIZE = 10;
const QUIET = 'shrink-0 bg-[var(--color-overlay-5)] text-text-primary hover:bg-text-primary/16';

interface PickerProps {
  existingUserIds?: string[];
  fullMessage?: string | null;
  onPick: (user: AdminUserRow) => Promise<void>;
}

interface Props extends PickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
}

/** Search-and-add user picker for admin member actions. Search runs 300 ms after typing stops. */
export default function UserPickerDialog({ open, onOpenChange, title, ...picker }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title}>
      {/* The sheet drops its content once it has closed, so every opening starts empty. */}
      <Picker {...picker} />
    </Sheet>
  );
}

function Picker({ existingUserIds = [], fullMessage, onPick }: PickerProps) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [total, setTotal] = useState(0);
  // The query the rows belong to; null until the first answer.
  const [searched, setSearched] = useState<string | null>(null);
  const [searching, setSearching] = useState(true);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const search = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = query.trim();
    let stale = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const result = await fetchAdminUsers({ search: q, limit: PAGE_SIZE });
        if (stale) return;
        setUsers(result.users);
        setTotal(result.total);
        setSearched(q);
        setSearchError(null);
      } catch (e) {
        if (stale) return;
        setSearchError(mapErrorToUserMessage(e, "Couldn't search users. Try again."));
      } finally {
        if (!stale) setSearching(false);
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, attempt]);

  // Both clear buttons go away with the words, so the focus moves back to the field.
  function clearSearch() {
    setQuery('');
    search.current?.querySelector('input')?.focus();
  }

  async function add(user: AdminUserRow) {
    setAddingId(user.id);
    setAddError(null);
    try {
      await onPick(user);
    } catch (e) {
      setAddError(mapErrorToUserMessage(e, "Couldn't add that user. Try again."));
    } finally {
      setAddingId(null);
    }
  }

  const firstLoad = searching && searched === null && !searchError;
  const nobody = searched !== null && !searching && !searchError && users.length === 0;
  return (
    <div className="space-y-3">
      <div ref={search} className="relative">
        <Input
          variant="search"
          aria-label="Search users"
          placeholder="Username or email"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pr-12"
        />
        {query && (
          <IconButton
            label="Clear search"
            icon={<X className="h-5 w-5" aria-hidden="true" />}
            onClick={clearSearch}
            className="absolute right-0.5 top-1/2 -translate-y-1/2 rounded-full"
          />
        )}
      </div>
      {searching && (
        <p role="status" className={firstLoad ? 'sr-only' : 'text-sm text-text-secondary'}>
          Searching…
        </p>
      )}
      {fullMessage && <p className="text-sm text-text-secondary">{fullMessage}</p>}
      {(searchError ?? addError) && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-[var(--color-text-danger)]">
            {searchError ?? addError}
          </p>
          {searchError && (
            <Button type="button" variant="ghost" isLoading={searching} onClick={() => setAttempt((n) => n + 1)} className={QUIET}>
              {RETRY_LABEL}
            </Button>
          )}
        </div>
      )}
      {firstLoad && (
        <div aria-hidden="true" className="divide-y divide-border-edge">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex min-h-14 items-center gap-3 py-2">
              <Skeleton variant="circle" className="shrink-0" />
              <Skeleton className="w-1/2" />
            </div>
          ))}
        </div>
      )}
      {nobody && (
        <div className="space-y-2">
          <p className="wrap-anywhere text-sm text-text-secondary">{searched ? `No one called "${searched}"` : 'No users yet'}</p>
          {searched && (
            <Button type="button" variant="ghost" onClick={clearSearch} className={QUIET}>
              Clear search
            </Button>
          )}
        </div>
      )}
      <ul className="divide-y divide-border-edge">
        {users.map((u) => (
          <li key={u.id} className="flex min-h-14 items-center gap-3 py-2">
            <Avatar name={u.username} image={u.avatarUrl ?? undefined} decorative />
            {/* Add goes under the words when they would get less than 130px at the normal text size. */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              <div className="min-w-0 flex-[1_1_8.125rem]">
                <p className="wrap-anywhere font-semibold text-text-primary">@{u.username}</p>
                <p className="wrap-anywhere text-sm text-text-secondary">{maskEmail(u.email)}</p>
              </div>
              {existingUserIds.includes(u.id) ? (
                <span className="shrink-0 text-sm text-text-secondary">Already a member</span>
              ) : (
                <Button
                  variant="ghost"
                  type="button"
                  className={QUIET}
                  aria-label={`Add @${u.username}`}
                  disabled={!!fullMessage || addingId !== null}
                  onClick={() => add(u)}
                >
                  {addingId === u.id ? 'Adding…' : 'Add'}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {total > PAGE_SIZE && (
        <p className="text-sm text-text-secondary">
          Showing {PAGE_SIZE} of {total}. Type more to narrow.
        </p>
      )}
    </div>
  );
}
