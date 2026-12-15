/** What the learning pages read from the address and the keyboard. */

/** "2,5" from the address; anything else there means no filter. */
export function labelIdsFrom(param: string | null): number[] {
  if (!param || !/^[1-9]\d{0,9}(,[1-9]\d{0,9})*$/.test(param)) return [];
  return [...new Set(param.split(',').map(Number))];
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** Buttons, links and a details' summary act on Space themselves. */
export function handlesSpace(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, a[href], summary') !== null;
}
