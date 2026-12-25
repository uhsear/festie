import { useState } from 'react';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { useInstallPrompt } from '../../hooks/useInstallPrompt';
import { isIOSSafari } from '../../hooks/useIOSInstall';
import { createLazyMount } from '../../lib/lazyMount';
import { isStandalone } from '../../lib/standalone';
import Button from '../ui/Button';

const lazyIosInstall = createLazyMount(() => import('../features/IOSInstallDrawer'));

/**
 * Install Festie row for Help and legal. Uses the prompt Header captured, the
 * iOS Add to Home Screen steps, or a plain how-to line where neither exists.
 */
export default function InstallAppRow() {
  const [installed, setInstalled] = useState(() => isStandalone());
  const [canPrompt, promptInstall] = useInstallPrompt();
  const [showSteps, setShowSteps] = useState(false);
  const IOSInstallDrawer = lazyIosInstall.useLazyMount(showSteps, () => setShowSteps(false));

  if (installed) return null;

  const ios = !canPrompt && isIOSSafari();

  const install = async () => {
    if ((await promptInstall()) === 'accepted') setInstalled(true);
  };

  return (
    <div className="flex min-h-11 items-center gap-3 border-b border-border-light py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-text-primary">{ACCOUNT_COPY.installTitle}</p>
        <p className="text-xs text-text-muted">
          {canPrompt || ios ? ACCOUNT_COPY.installHint : ACCOUNT_COPY.installUnsupported}
        </p>
      </div>
      {canPrompt && (
        <Button variant="secondary" size="sm" className="min-h-[44px] shrink-0" onClick={() => void install()}>
          {ACCOUNT_COPY.installButton}
        </Button>
      )}
      {ios && (
        <Button
          variant="secondary"
          size="sm"
          className="min-h-[44px] shrink-0"
          onPointerDown={lazyIosInstall.prefetch}
          onFocus={lazyIosInstall.prefetch}
          onClick={() => setShowSteps(true)}
        >
          {ACCOUNT_COPY.installHowTo}
        </Button>
      )}
      {/* Closing from here skips the 30-day dismissal the automatic sheet records. */}
      {ios && IOSInstallDrawer && <IOSInstallDrawer open={showSteps} onClose={() => setShowSteps(false)} />}
    </div>
  );
}
