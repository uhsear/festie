import { Link } from '@tanstack/react-router';
import { AUTH_COPY } from '@festie/shared/constants';
import BrandMark from '../brand/BrandMark';
import BrandWordmark from '../brand/BrandWordmark';

/**
 * One brand block for login, register, forgot-password and reset-password:
 * the mark (a link home), left-aligned with the form column, the FESTIE wordmark and a one-line subtitle.
 */
export default function AuthBrand({ subtitle, heading }: { subtitle?: string; heading?: string }) {
  return (
    <div className="flex w-full max-w-[360px] flex-col items-start text-left mb-8 relative z-[1]">
      <Link
        to="/"
        aria-label="Festie home"
        className="mb-4 inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
      >
        <BrandMark size={64} />
      </Link>
      <BrandWordmark height={40} className="mb-3" />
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
