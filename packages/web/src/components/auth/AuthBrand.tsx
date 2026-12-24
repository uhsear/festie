import { Link } from '@tanstack/react-router';
import { FESTIE_DISPLAY_NAME } from '@festie/shared/brand';
import { AUTH_COPY } from '@festie/shared/constants';
import BrandWordmark from '../brand/BrandWordmark';

/**
 * One brand block for login, register, forgot-password and reset-password:
 * the large FESTIE name (a link home), left-aligned with the form column, and a one-line subtitle.
 */
export default function AuthBrand({ subtitle, heading }: { subtitle?: string; heading?: string }) {
  return (
    <div className="flex w-full max-w-[360px] flex-col items-start text-left mb-11 relative z-[1]">
      <Link
        to="/"
        aria-label="Festie home"
        // The negative margin undoes the clear space inside the drawing, so the pole sits on the column edge.
        className="-ml-2.5 mb-4 inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
      >
        <BrandWordmark drawing={FESTIE_DISPLAY_NAME} height={102} />
      </Link>
      {/* The page's purpose is the h1: the subtitle when there is one, else a screen-reader-only `heading` above the tagline. */}
      {!subtitle && heading && <h1 className="sr-only">{heading}</h1>}
      {subtitle ? (
        <h1 className="text-text-secondary text-[length:var(--font-size-16)] tracking-[0.5px] font-normal">{subtitle}</h1>
      ) : (
        <p className="text-text-secondary text-[length:var(--font-size-16)] tracking-[0.5px]">{AUTH_COPY.tagline}</p>
      )}
    </div>
  );
}
