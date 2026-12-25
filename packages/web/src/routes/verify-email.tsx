import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useAuthStore } from '@festie/shared';
import { verifyEmailFailure } from '@festie/shared/services/api';
import { useAuthStore as useSession } from '@festie/shared/stores/authStore';
import { AUTH_COPY } from '@festie/shared/constants';
import BrandWordmark from '../components/brand/BrandWordmark';
import GuestFooter from '../components/layout/GuestFooter';
import Button, { buttonClasses } from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import LoadingState from '../components/ui/LoadingState';
import { RenderErrorBoundary } from '../components/layout/RouteErrorBoundary';

type Outcome = { kind: 'done'; moved: boolean } | { kind: 'dead'; message?: string } | null;

export default function VerifyEmailPage() {
  return (
    <RenderErrorBoundary name="verify-email">
      <VerifyEmailPageInner />
    </RenderErrorBoundary>
  );
}

function VerifyEmailPageInner() {
  const { token } = useSearch({ from: '/verify-email' });
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [error, setError] = useState('');
  const newsRef = useRef<HTMLParagraphElement & HTMLDivElement>(null);
  // router.tsx draws the legal links under this page for a guest only.
  const hasSession = useSession((s) => s.user != null);

  // Each state takes the place of the one before, with its button, so the focus moves to the words that are new
  // (the h1 already carries the state title). The first question has none: the page change announces it.
  useEffect(() => {
    newsRef.current?.focus();
  }, [busy, outcome, error, token]);

  const confirm = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const { sessionsRevoked } = await useAuthStore.getState().verifyEmail(token);
      setOutcome({ kind: 'done', moved: sessionsRevoked });
    } catch (err) {
      const failure = verifyEmailFailure(err, AUTH_COPY.verifyFailed);
      if (failure.dead) setOutcome({ kind: 'dead', message: failure.message });
      else setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const line = 'max-w-[32ch] text-base text-pretty wrap-anywhere';
  let page: ReactNode;
  if (busy) {
    page = (
      <div ref={newsRef} tabIndex={-1} data-focus-sink>
        <h1 className="sr-only">{AUTH_COPY.verifyEmailTitle}</h1>
        <LoadingState label={AUTH_COPY.verifyEmailBusy} />
      </div>
    );
  } else if (!token || outcome) {
    const done = outcome?.kind === 'done';
    const moved = done && outcome.moved;
    const taken = outcome?.kind === 'dead' ? outcome.message : undefined;
    const title = moved
      ? AUTH_COPY.verifyEmailMovedTitle
      : done
        ? AUTH_COPY.verifyEmailDone
        : taken
          ? AUTH_COPY.verifyEmailTakenTitle
          : AUTH_COPY.verifyEmailExpiredTitle;
    const body = moved ? AUTH_COPY.verifyEmailMovedBody : done ? AUTH_COPY.verifyEmailDoneBody : taken || AUTH_COPY.verifyEmailExpiredBody;
    const toApp = done ? !moved : Boolean(useAuthStore.getState().user);
    page = (
      <>
        <PageTitle title={title} illustration={done ? 'done' : 'notFound'} />
        <p ref={newsRef} tabIndex={-1} data-focus-sink className={`${line} text-text-secondary`}>
          {body}
        </p>
        <Link to={toApp ? '/' : '/login'} className={buttonClasses({ size: 'lg', className: 'mt-2' })}>
          {toApp ? AUTH_COPY.openFestie : AUTH_COPY.backToSignIn}
        </Link>
      </>
    );
  } else {
    page = (
      <>
        <PageTitle title={AUTH_COPY.verifyEmailTitle} />
        <p className={`${line} text-text-secondary`}>{AUTH_COPY.verifyEmailBody}</p>
        {error && (
          <p ref={newsRef} tabIndex={-1} data-focus-sink role="alert" className={`${line} text-text-danger`}>
            {error}
          </p>
        )}
        <Button type="button" size="lg" className="mt-2" onClick={confirm}>
          {AUTH_COPY.verifyEmailButton}
        </Button>
      </>
    );
  }

  return (
    // shortcut: the frame of components/auth/MessagePage of the Discord pages, use that one when both are on main.
    <div className="relative z-[1] flex w-[calc(100vw-32px)] max-w-[44rem] flex-1 flex-col">
      <Link
        to="/"
        aria-label="Festie home"
        className="inline-flex min-h-11 items-center self-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
      >
        {/* Undoes the clear space inside the drawing, as AuthBrand does, so the F stands over the legal links. */}
        <BrandWordmark className="-ml-[4px]" />
      </Link>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6">{page}</div>
      {hasSession && <GuestFooter />}
    </div>
  );
}

// The line under the title takes the focus, so the page draws it and EmptyState draws the picture and the title.
function PageTitle({ title, illustration }: { title: string; illustration?: 'done' | 'notFound' }) {
  return <EmptyState page headingLevel={1} title={title} illustration={illustration} className="min-h-0 px-0 py-0 sm:py-0" />;
}
