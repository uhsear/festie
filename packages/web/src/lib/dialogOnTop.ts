/**
 * The onEscapeKeyDown of every modal that can have a dialog on top. A new dialog is on screen a moment before Radix
 * listens for its Escape, and in that moment the modal under it gets the key press and would close with the dialog.
 * This keeps the modal and gives the key press to the dialog. Portals append to the body, so the top one is the last one.
 */
export function leaveToDialogOnTop(event: KeyboardEvent, content: Element | null): void {
  const top = [...document.querySelectorAll('[role="dialog"][data-state="open"]')].at(-1);
  if (!content || !top || !(content.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
  event.preventDefault();
  // When it is still too early the press comes back here and goes round once more.
  setTimeout(() => top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
}
