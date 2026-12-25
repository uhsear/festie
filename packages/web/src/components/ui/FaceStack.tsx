import { faceStack, faceStackLabel, type FacePerson } from '@festie/shared/utils/faces';
import { cn } from '../../lib/utils';
import Avatar, { FACE_CLASS, faceRim, type FaceSize } from './Avatar';

interface FaceStackProps {
  people: FacePerson[];
  /** Discs, the number included. */
  max?: number;
  size?: FaceSize;
  className?: string;
}

/** Several people: at most three discs, the last one a number. The spoken line has every name. */
export default function FaceStack({ people, max = 3, size = 32, className }: FaceStackProps) {
  if (people.length === 0) return null;
  const { shown, more } = faceStack(people, max);
  return (
    <span role="img" aria-label={faceStackLabel(people)} className={cn('inline-flex shrink-0', className)}>
      {shown.map((p, i) => (
        <Avatar
          key={i}
          name={p.name}
          image={p.image ?? undefined}
          old={p.old}
          size={size}
          decorative
          // An old face has no fill of its own, so the face under it would show through.
          className={cn('rounded-full bg-bg-primary', i > 0 && '-ml-2')}
        />
      ))}
      {more && (
        <span
          aria-hidden="true"
          className={cn('relative -ml-2 flex-center rounded-full bg-bg-primary font-bold tabular-nums text-text-primary', FACE_CLASS[size], faceRim(size))}
        >
          {more}
        </span>
      )}
    </span>
  );
}
