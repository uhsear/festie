import { useQuery } from '@tanstack/react-query';
import { fetchSharingStatus } from '@festie/shared/services/sharing';
import { SHARING_STATUS_KEY } from './useDiscordSharing';

const loadSharingStatus = () =>
  fetchSharingStatus().catch((err) => {
    console.error('Could not load sharing status', err);
    throw err;
  });

/** What the server says this user shares. Everything that changes sharing must update or invalidate SHARING_STATUS_KEY. */
export function useSharingStatus(enabled = true) {
  const query = useQuery({
    queryKey: SHARING_STATUS_KEY,
    queryFn: loadSharingStatus,
    enabled,
    staleTime: 0,
    // Other screens change sharing too (a crew status with a location), so a later visit must not show the last answer.
    gcTime: 0,
    // Without a network the check must fail, not pause: a paused one would say "checking" for good.
    networkMode: 'always',
  });
  return {
    // Dropped after a failed check: old data could say nothing is shared when something is.
    status: query.isSuccess ? query.data : undefined,
    loading: query.isFetching && !query.isSuccess,
    failed: query.isError && !query.isFetching,
    refetch: query.refetch,
  };
}
