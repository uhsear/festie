import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DISCORD_CONSENT_VERSION } from '@festie/shared/constants/discordCopy';
import { api } from '@festie/shared/services/api';

export const DISCORD_SHARING_KEY = ['account', 'discord-sharing'] as const;
/** The query behind useSharingStatus. It lives here so this hook does not import services/sharing, which loads the live location store. */
export const SHARING_STATUS_KEY = ['account', 'sharing'] as const;

/** The "Share my picks in Discord" setting. Off until the user turns it on. Enabled only once Discord is linked. */
export function useDiscordSharing(enabled = true) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: DISCORD_SHARING_KEY,
    queryFn: () => api.get<{ enabled: boolean }>('/account/discord-sharing'),
    enabled,
    staleTime: 30_000,
  });
  const mutation = useMutation({
    mutationFn: (next: boolean) => api.put<{ enabled: boolean }>('/account/discord-sharing', next ? { enabled: next, copyVersion: DISCORD_CONSENT_VERSION } : { enabled: next }),
    onSuccess: (data) => {
      queryClient.setQueryData(DISCORD_SHARING_KEY, data);
      void queryClient.invalidateQueries({ queryKey: SHARING_STATUS_KEY });
    },
  });
  return { query, setEnabled: mutation.mutateAsync, saving: mutation.isPending };
}
