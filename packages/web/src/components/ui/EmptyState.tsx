import React, { useEffect, useState } from 'react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { illustrationAccent, illustrationSlot, type IllustrationName } from '@festie/shared/illustrations/meta';
import { AlertCircle, Compass, Heart, Inbox, Users, WifiOff, type LucideIcon } from 'lucide-react';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import Button from './Button';
import GhostRow from './GhostRow';
import type { GhostRowKind } from '@festie/shared/constants/ghostRows';
import { cn } from '../../lib/utils';

// Shown at 48px instead of the illustration when the viewport is short (theme.css).
const FALLBACK_ICON: Record<IllustrationName, LucideIcon> = {
  noPicks: Heart,
  noCrew: Users,
  emptyList: Inbox,
  offline: WifiOff,
  loadError: AlertCircle,
  notFound: Compass,
};

type IllustrationModule = typeof import('@festie/shared/illustrations');
let illustrationModule: IllustrationModule | undefined;
let illustrationLoad: Promise<IllustrationModule> | undefined;

// The art lives in its own lazy chunk so the six SVGs stay out of the first-paint chunk. The service worker
// precaches it, so offline states still draw it once the worker is installed.
function loadIllustrations(): Promise<IllustrationModule> {
  illustrationLoad ??= import('@festie/shared/illustrations').then(
    (m) => (illustrationModule = m),
    (err: unknown) => {
      illustrationLoad = undefined; // let the next mount retry
      throw err;
    },
  );
  return illustrationLoad;
}

/** Reserves the shared slot at once, so the art arriving later shifts nothing. Stays empty if the chunk cannot load. */
function Illustration({ name, ink, accent }: { name: IllustrationName; ink: string; accent: string }) {
  const [mod, setMod] = useState(illustrationModule);
  useEffect(() => {
    if (mod) return;
    let live = true;
    loadIllustrations().then(
      (m) => live && setMod(m),
      () => undefined, // cold offline first visit: the title and description still render
    );
    return () => {
      live = false;
    };
  }, [mod]);
  return (
    <div
      aria-hidden="true"
      style={{ width: illustrationSlot.width, height: illustrationSlot.height }}
      className="empty-state-illustration"
    >
      {mod && (
        <img
          alt=""
          src={mod.illustrationDataUri(name, ink, accent)}
          width={illustrationSlot.width}
          height={illustrationSlot.height}
          className="h-full w-full object-contain"
        />
      )}
    </div>
  );
}

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  cta?: {
    label: string;
    onClick: () => void;
  };
  illustration?: IllustrationName;
  /** A product-derived ghost row drawn instead of the illustration. */
  ghostRow?: GhostRowKind;
  secondaryCta?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
  /** A short, icon-only block for an empty section that shares a screen with others. Drops the illustration and the 200px floor. */
  compact?: boolean;
  /** Heading level of the title. Defaults to 2; a page with no other content passes 1. */
  headingLevel?: 1 | 2 | 3 | 4;
}

export default function EmptyState({
  icon,
  title,
  description,
  cta,
  illustration,
  ghostRow,
  secondaryCta,
  className,
  compact = false,
  headingLevel = 2,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;
  // Read the ink from the tokens, not the DOM: data-theme is applied in a later effect.
  const theme = useUIStore((s) => s.theme);
  const palette = theme === 'daylight' ? colorsDaylight : colors;
  const ink = palette.text.secondary;
  const accentRole = illustration ? illustrationAccent[illustration] : null;
  const accent = accentRole ? palette.accent[accentRole] : ink;
  return (
    <div
      // A load error appears when a tab finishes loading; announce it.
      role={illustration === 'loadError' ? 'alert' : undefined}
      className={cn(
        // R21: Container with flex centering.
        // Vertical padding scales with viewport so the empty state stays
        // proportionate in tight panels (crew/picks) and roomy on desktop.
        // className can still override (e.g. festival-mode's compact slot).
        'empty-state flex flex-col items-center justify-center gap-4 py-4 sm:py-6 px-6 text-center',
        compact ? 'min-h-0' : 'min-h-[200px]',
        className,
      )}
    >
      <div className="flex flex-col items-center gap-4 w-full">
        {ghostRow ? (
          <GhostRow kind={ghostRow} />
        ) : illustration && !compact ? (
          <>
            <Illustration name={illustration} ink={ink} accent={accent} />
            <div className="empty-state-fallback-icon justify-center" aria-hidden="true">
              <div className="text-text-secondary [&_svg]:w-12 [&_svg]:h-12">
                {icon ?? React.createElement(FALLBACK_ICON[illustration])}
              </div>
            </div>
          </>
        ) : (
          (icon || (compact && illustration)) && (
            <div className="flex justify-center">
              <div className="text-text-secondary [&_svg]:w-12 [&_svg]:h-12">
                {icon ?? (illustration ? React.createElement(FALLBACK_ICON[illustration]) : null)}
              </div>
            </div>
          )
        )}

        <Heading className="type-title font-semibold text-text-primary text-balance">{title}</Heading>

        {description && (
          <p className="text-sm text-text-secondary max-w-[280px] text-pretty">{description}</p>
        )}

        {(cta || secondaryCta) && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            {cta && (
              <Button variant="primary" size="md" onClick={cta.onClick}>
                {cta.label}
              </Button>
            )}
            {secondaryCta && (
              <Button
                variant="secondary"
                size="md"
                onClick={secondaryCta.onClick}
              >
                {secondaryCta.label}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
