import { useIOSInstall } from '../../hooks/useIOSInstall';
import { createLazyMount } from '../../lib/lazyMount';

const lazyIosInstall = createLazyMount(() => import('./IOSInstallDrawer'));

/** Decides when the "Add to Home Screen" sheet is due. AppShell loads it on an iPhone or iPad only. */
export default function IOSInstallHost() {
  // Gated to a return visit (second session), 10s + 1 interaction, and a 30-day cooldown.
  const { shouldShow, dismiss } = useIOSInstall();
  const IOSInstallDrawer = lazyIosInstall.useLazyMount(shouldShow);
  return IOSInstallDrawer && <IOSInstallDrawer open={shouldShow} onClose={dismiss} />;
}
