import { useAnimatedNumber } from '../../hooks/useAnimatedNumber';

interface WrapHeroProps {
  /** The one number the recap leads with. */
  value: number;
  label: string;
  /** One quiet line of supporting facts under the number. */
  detail?: string;
}

/** Stacked recap, same weight as the mobile hero: a count-up display number, its label, then the supporting facts. */
export default function WrapHero({ value, label, detail }: WrapHeroProps) {
  const animated = useAnimatedNumber(value, { duration: 800, decimals: 0, startFrom: 0 });
  return (
    <div className="flex flex-col items-center gap-1 py-2 text-center">
      <span className="type-display-xl text-accent-aqua" aria-hidden="true">
        {animated}
      </span>
      <span className="sr-only">{value}</span>
      <p className="type-title text-text-primary">{label}</p>
      {detail && <p className="text-sm text-text-secondary">{detail}</p>}
    </div>
  );
}
