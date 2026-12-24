import { createLazyMount } from '../../lib/lazyMount';
import { useToasts } from '../../lib/toastContext';

const lazyToast = createLazyMount(() => import('./Toast'));
/** main.tsx calls it after the first render, so the stack is there before a toast needs it. */
export const prefetchToast = lazyToast.prefetch;

/** Keeps the toast stack out of the start-up bundle. The spoken message does not wait for it: ToastProvider announces it. */
export default function ToastHost() {
  const Toast = lazyToast.useLazyMount(useToasts().length > 0);
  return Toast && <Toast />;
}
