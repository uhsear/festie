import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { PictureName } from '@festie/shared/illustrations/meta';
import { useAuthStore } from '@festie/shared/stores/authStore';
import BrandWordmark from '../brand/BrandWordmark';
import GuestFooter from '../layout/GuestFooter';
import EmptyState from '../ui/EmptyState';
import LoadingState from '../ui/LoadingState';

interface MessagePageProps {
  /** The h1. With `waiting` it is only spoken. */
  title: string;
  line?: string;
  picture?: PictureName;
  /** `alert` for a failure, `status` for news that the visitor did not cause here. */
  role?: 'alert' | 'status';
  /** Something still runs: the waving flag over this line. */
  waiting?: string;
  /** The buttons: a large Button, or a Link with `buttonClasses({ size: 'lg' })`. The filled one first. */
  children?: ReactNode;
}

/** A page outside the app that says one thing: the name at the top, the words in the middle, the legal links at the end. */
export default function MessagePage({ title, line, picture, role, waiting, children }: MessagePageProps) {
  // router.tsx draws the legal links under these pages for a guest only.
  const signedIn = useAuthStore((s) => s.user != null);
  return (
    <div className="relative z-[1] flex w-full max-w-[44rem] flex-1 flex-col">
      <Link
        to="/"
        aria-label="Festie home"
        className="inline-flex min-h-11 items-center self-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
      >
        <BrandWordmark />
      </Link>
      <div className="flex flex-1 flex-col items-center justify-center py-6">
        <div aria-live="polite" className="w-full">
          {waiting ? (
            <>
              <h1 className="sr-only">{title}</h1>
              <LoadingState label={waiting} />
            </>
          ) : (
            // The key makes a new element of a new state, so a screen reader hears it.
            // The title stops growing where its longest word fills a narrow window.
            <div key={role ?? 'page'} role={role} className="[--font-size-32:min(2rem,15vw)]">
              <EmptyState page headingLevel={1} title={title} description={line} illustration={picture} className="min-h-0 px-0 py-0 sm:py-0" />
            </div>
          )}
        </div>
        {children && <div className="mt-5 grid max-w-full gap-2">{children}</div>}
      </div>
      {signedIn && <GuestFooter />}
    </div>
  );
}
