/** What the learning pages read from the keyboard. */

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** Buttons, links and a details' summary act on Space themselves. */
export function handlesSpace(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, a[href], summary') !== null;
}

/**
 * Whether a key pressed is the page's: on the page, or on nothing in
 * particular (the body); not in the header or the update notice. A page shown
 * inside a shell marked `data-key-scope` (the Cards page with its ways) also
 * takes the keys pressed on the shell's own controls, so picking a way with
 * the keyboard does not leave the keys dead.
 */
export function isPageKey(event: KeyboardEvent, host: HTMLElement): boolean {
  const scope = host.closest('[data-key-scope]') ?? host;
  return !(event.target instanceof Node) || event.target === host.ownerDocument.body || scope.contains(event.target);
}
