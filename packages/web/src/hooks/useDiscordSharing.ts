import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DISCORD_CONSENT_VERSION } from '@festie/shared/constants/discordCopy';
import { api } from '@festie/shared/services/api';

const KEY = ['account', 'discord-sharing'] as const;

/** The "Share my picks in Discord" setting. Off until the user turns it on. Enabled only once Discord is linked. */
export function useDiscordSharing(enabled = true) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: () => api.get<{ enabled: boolean }>('/account/discord-sharing'),
    enabled,
    staleTime: 30_000,
  });
  const mutation = useMutation({
    mutationFn: (next: boolean) => api.put<{ enabled: boolean }>('/account/discord-sharing', next ? { enabled: next, copyVersion: DISCORD_CONSENT_VERSION } : { enabled: next }),
    onSuccess: (data) => queryClient.setQueryData(KEY, data),
  });
  return { query, setEnabled: mutation.mutateAsync, saving: mutation.isPending };
}
