import { GUEST_LEGAL_COPY } from '@festie/shared/constants';
import { cn } from '../../lib/utils';

const linkClass = cn(
  // px-1.5, not px-2: the five links and their dots then fit one line at 320px.
  'inline-flex min-h-11 items-center px-1.5 text-xs text-text-muted underline underline-offset-2',
  'hover:text-text-primary rounded-sm',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
);

const EXTRA_LINKS = [
  { label: 'Support', href: '/support.html' },
  { label: 'DMCA', href: '/dmca.html' },
  { label: 'Security', href: '/security-whitepaper.html' },
] as const;

// Support already lists the mailbox, so the footer has no separate Help mailto link.
const NewTabCue = () => <span className="sr-only"> (opens in a new tab)</span>;

/** Privacy, Terms and Support for signed-out visitors. Sits in the page flow, so it never overlays the tab bar or SOS. */
export default function GuestFooter() {
  const { ariaLabel, privacy, terms, privacyPath, termsPath } = GUEST_LEGAL_COPY;
  const links = [{ label: privacy, href: privacyPath }, { label: terms, href: termsPath }, ...EXTRA_LINKS];
  return (
    <footer aria-label={ariaLabel} className="shrink-0 flex flex-wrap items-center justify-center py-4" data-guest-footer>
      {links.map(({ label, href }, i) => (
        <span key={href} className="contents">
          {i > 0 && <span aria-hidden="true" className="text-xs text-text-muted">·</span>}
          <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {label}
            <NewTabCue />
          </a>
        </span>
      ))}
    </footer>
  );
}
