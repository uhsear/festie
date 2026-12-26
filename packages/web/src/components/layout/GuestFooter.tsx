import { GUEST_LEGAL_COPY } from '@festie/shared/constants';
import { cn } from '../../lib/utils';

const linkClass = cn(
  'inline-flex min-h-11 min-w-11 items-center justify-center px-[3px] text-sm text-text-secondary no-underline underline-offset-[3px]',
  'hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
);

const EXTRA_LINKS = [
  { label: 'Support', href: '/support.html' },
  { label: 'DMCA', href: '/dmca.html' },
  { label: 'Security', href: '/security-whitepaper.html' },
] as const;

// Support already lists the mailbox, so the footer has no separate Help mailto link.
const NewTabCue = () => <span className="sr-only"> (opens in a new tab)</span>;

/**
 * Privacy, Terms and Support for signed-out visitors, drawn like the legal row of the public pages (`.ds-links`).
 * Sits in the page flow, so it never overlays the tab bar or SOS. `className` sets the width of the page's column,
 * because the row starts at the left edge of that column.
 */
export default function GuestFooter({ className }: { className?: string }) {
  const { ariaLabel, privacy, terms, privacyPath, termsPath } = GUEST_LEGAL_COPY;
  const links = [{ label: privacy, href: privacyPath }, { label: terms, href: termsPath }, ...EXTRA_LINKS];
  return (
    <footer aria-label={ariaLabel} className={cn('w-full shrink-0 py-4', className)} data-guest-footer>
      <div className="-mx-[3px] flex flex-wrap gap-x-1.5">
        {links.map(({ label, href }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {label}
            <NewTabCue />
          </a>
        ))}
      </div>
    </footer>
  );
}
