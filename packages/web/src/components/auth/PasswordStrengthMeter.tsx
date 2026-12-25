import { passwordStrength } from '@festie/shared/utils';

/** Strength guidance while typing. The shared password policy stays authoritative. */
export default function PasswordStrengthMeter({
  password,
  username,
  email,
}: {
  password: string;
  username?: string | null;
  email?: string | null;
}) {
  const { score, label } = passwordStrength(password, { username, email });
  // The status node stays mounted (empty at score 0) so screen readers register it before the first text lands.
  return (
    <div role="status">
      {score > 0 && (
        <div className="mt-2">
          <p className="text-sm text-text-primary">
            <span aria-hidden="true">Password: {label.toLowerCase()}</span>
            <span className="sr-only">Password strength: {label}</span>
          </p>
          {/* Four quarters without gaps: one bar with the look of ui/Meter. */}
          <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-[var(--color-overlay-5)]" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                data-testid="strength-segment"
                data-filled={i <= score}
                // The pixel to the left covers the seam that a fractional width leaves between two quarters.
                className={`flex-1 ${i <= score ? '-ml-px bg-accent-aqua forced-colors:bg-[Highlight]' : ''} ${i === score ? 'rounded-r-full' : ''}`}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
