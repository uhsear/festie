/** Stops a press on a toast from closing the modal under it. Every modal's onPointerDownOutside uses it. */
export function keepOpenForToast(event: CustomEvent<{ originalEvent: PointerEvent }>): void {
  const { target } = event.detail.originalEvent;
  if (target instanceof Element && target.closest('[data-toast-host]')) event.preventDefault();
}
