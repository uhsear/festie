import { useAuthStore } from '@festie/shared';
import Button from '../ui/Button';
import FestivalArtists from './FestivalArtists';
import { useAdminSearch } from './useAdminSearch';

/**
 * Admin: the global artist repository, with no festival picked. A `q` in the URL (the Find palette) starts the search.
 * The review queue and the organizer suggestions are separate queues, so this tab links to both.
 */
export default function AdminArtists() {
  const [{ q }, setAdminSearch] = useAdminSearch();
  const organizerPlatform = useAuthStore((state) => state.user?.organizerPlatform !== false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => setAdminSearch({ tab: 'review' })}>
          Open Artist review
        </Button>
        {organizerPlatform && (
          <Button size="sm" variant="secondary" onClick={() => setAdminSearch({ tab: 'organizations', section: 'artists' })}>
            Open Artist suggestions
          </Button>
        )}
      </div>
      <FestivalArtists key={q ?? ''} initialQuery={q} />
    </div>
  );
}
