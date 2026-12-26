import { useFestivalStore } from '@festie/shared';
import { identityLabel } from '@festie/shared/utils';
import Avatar from '../ui/Avatar';

interface UserMenuProfileCardProps {
  user: {
    username: string;
    name?: string;
    avatarUrl?: string;
  };
}

const picksLabel = (n: number) => (n === 0 ? 'no picks yet' : `${n} ${n === 1 ? 'pick' : 'picks'}`);

export default function UserMenuProfileCard({ user }: UserMenuProfileCardProps) {
  const currentFestival = useFestivalStore((state) => state.currentFestival);
  const currentProfile = useFestivalStore((state) => state.currentProfile);
  const name = identityLabel(user);
  const line = currentFestival
    ? `${currentFestival.name}, ${currentProfile ? picksLabel(Object.keys(currentProfile.picks ?? {}).length) : 'not joined'}`
    : `@${user.username}`;

  return (
    <div className="mb-2 flex items-center gap-3 max-md:[--spacing:4px]" data-testid="user-menu-profile">
      <Avatar name={name} image={user.avatarUrl} size="lg" decorative />
      <div className="min-w-0">
        {/* On a phone it grows up to 28px, like the title of the guide: larger, and a name of ten letters breaks inside the word at 320px. */}
        <p className="type-display-sm line-clamp-2 wrap-anywhere max-sm:text-[min(1.25rem,28px)]">{name}</p>
        <p className="mt-0.5 line-clamp-3 text-sm text-text-secondary wrap-anywhere">{line}</p>
      </div>
    </div>
  );
}
