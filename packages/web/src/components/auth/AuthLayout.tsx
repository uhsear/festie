import { useState, type ReactNode } from 'react';
import { DEFAULT_STAGE_COLORS } from '@festie/shared/utils';
import AuthBrand from './AuthBrand';
import { readPendingInviteCode } from './invite';

// Illustrative sample lineup (made-up acts). It shows what Festie is for before sign-in.
const SAMPLE_SETS = [
  { time: '9:30 PM', artist: 'Aurora Lane', rail: 'var(--stage-purple-accessible)' },
  { time: '10:45 PM', artist: 'Night Circuit', rail: 'var(--color-accent-amber)' },
  { time: '11:50 PM', artist: 'Low Tide Club', rail: DEFAULT_STAGE_COLORS[0] },
] as const;

interface AuthLayoutProps {
  /** The title. Sign in and create account leave it out and show the tagline. */
  subtitle?: string;
  /** Screen-reader-only h1 for the pages that show the tagline (sign in, create account). */
  heading?: string;
  /** One line under the title. */
  line?: string;
  children: ReactNode;
}

/**
 * The frame of every page before the app: one column of 420px on the page ground. From 1024px it stands in the right
 * half (components.css keeps the left half free while the `aside` is there) beside three sample acts. A visitor with an
 * invite came for a crew, so that visitor gets no sample and the column stands in the middle.
 */
export default function AuthLayout({ subtitle, heading, line, children }: AuthLayoutProps) {
  const [invited] = useState(() => readPendingInviteCode() !== null);
  return (
    <>
      {!invited && (
        <aside
          aria-hidden="true"
          data-testid="auth-lineup-panel"
          className="fixed inset-y-0 left-0 hidden w-1/2 content-center border-r border-border-edge px-16 lg:grid"
        >
          <ul className="grid gap-8 text-left">
            {SAMPLE_SETS.map(({ time, artist, rail }) => (
              <li key={artist} className="flex gap-3">
                <span className="w-1 shrink-0 rounded-full" style={{ background: rail }} />
                <span className="min-w-0">
                  <span className="block text-sm tabular-nums text-text-secondary">{time}</span>
                  <span className="type-display-lg block text-text-primary wrap-anywhere">{artist}</span>
                </span>
              </li>
            ))}
          </ul>
        </aside>
      )}
      {/* Parts that still end at 360px take the whole column. */}
      <div className="relative z-[1] w-full max-w-[420px] text-left [&>*]:max-w-none">
        <AuthBrand subtitle={subtitle} heading={heading} line={line} />
        {children}
      </div>
    </>
  );
}
