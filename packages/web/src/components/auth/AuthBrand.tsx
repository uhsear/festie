import { Link } from '@tanstack/react-router';
import { AUTH_COPY } from '@festie/shared/constants';
import BrandWordmark from '../brand/BrandWordmark';

/** The FESTIE name as a link home, at one place on AuthBrand and MessagePage, so it stays still from one to the other. */
export function HomeName() {
  return (
    <Link
      to="/"
      aria-label="Festie home"
      // The mark is 28px in a target of 44px, so 8px of the space above and below belong to the target.
      className="-mt-2 mb-4 flex min-h-11 w-fit min-w-11 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
    >
      {/* Undoes the clear space inside the drawing, so the F stands on the left edge. In px, because the drawing does not grow with the text. */}
      <BrandWordmark className="-ml-[4px]" />
    </Link>
  );
}

/**
 * The top of every page before the app: the FESTIE name (a link home), the title and one line, all on the left edge.
 * Without a `subtitle` the title is the tagline, and `heading` names the page for a screen reader.
 */
export default function AuthBrand({ subtitle, heading, line }: { subtitle?: string; heading?: string; line?: string }) {
  return (
    <div className="mb-6">
      <HomeName />
      {subtitle ? (
        <h1 className="type-heading text-text-primary text-balance wrap-anywhere">{subtitle}</h1>
      ) : (
        <>
          {heading && <h1 className="sr-only">{heading}</h1>}
          <p className="type-heading whitespace-pre-line text-text-primary">{AUTH_COPY.tagline}</p>
        </>
      )}
      {line && <p className="mt-2 text-text-secondary text-pretty wrap-anywhere">{line}</p>}
    </div>
  );
}
