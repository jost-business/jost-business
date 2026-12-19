import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, output, signal, viewChild } from '@angular/core';

export type SwipeDirection = 'next' | 'back';

/** A swipe counts once the finger went this far sideways (CSS pixels)... */
const DISTANCE = 80;
/** ...or went at least this far, fast: a flick. */
const FLICK_DISTANCE = 30;
/** Pixels per millisecond: about a phone's width in half a second. */
const FLICK_SPEED = 0.6;
/** Below this the finger may still be on its way up or down, so nothing moves yet. */
const SLOP = 8;
/** Degrees the card tilts per pixel it is pulled, like a card held at its bottom. */
const TILT = 1 / 20;
/** Without a card that way the card only gives a little, then comes back. */
const RESISTANCE = 0.25;

const LEAVE_MS = 200;
const SETTLE_MS = 180;
const ENTER_MS = 160;

/**
 * Makes the card it holds swipeable on touch screens, the way phones teach
 * it: the card follows the finger and tilts, flies out past a threshold or
 * springs back, and the cards still to come lie stacked behind it. A swipe
 * to the left brings the next card, to the right the one before; a way
 * that is closed only gives a little.
 *
 * Fingers and pens only: with a mouse a drag selects text, and keys and
 * buttons are there for everyone. The motion is only a way to see what
 * happens: the outcome comes out as `swiped` either way, at once when the
 * user asked for less motion.
 */
@Component({
  selector: 'jost-swipe-card',
  templateUrl: './swipe-card.component.html',
  styleUrl: './swipe-card.component.scss',
  host: { '[class.hint]': 'hint() && !touched()' },
})
export class SwipeCardComponent {
  /** Whether there is a card before this one, so a swipe to the right goes somewhere. */
  readonly canGoBack = input(false);
  /** Whether a swipe to the left may move on yet: a question waits for its answer. */
  readonly canGoNext = input(true);
  /** How many cards come after this one: up to two lie visibly behind it. */
  readonly behind = input(0);
  /** Nudges the card once, to show it moves: for a user who has not swiped yet. */
  readonly hint = input(false);

  readonly swiped = output<SwipeDirection>();

  protected readonly layers = computed(() => Math.min(this.behind(), 2));
  protected readonly transform = computed(() => {
    const offset = this.offset();
    return offset === 0 ? null : `translateX(${offset}px) rotate(${offset * TILT}deg)`;
  });
  /**
   * A finger was on the card: the nudge stops for good. A running CSS
   * animation outranks the card's own transform, so the card would not
   * follow the finger while it plays.
   */
  protected readonly touched = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly card = viewChild.required<ElementRef<HTMLElement>>('card');
  private readonly injector = inject(Injector);
  /** Where the card is pulled to, while the finger holds it. */
  private readonly offset = signal(0);
  private start: { id: number; x: number; y: number; time: number } | null = null;
  /** Whether the finger moved sideways enough to hold the card (and not scroll the page). */
  private holding = false;

  protected pressed(event: PointerEvent): void {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    this.start = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp };
    this.holding = false;
    this.touched.set(true);
  }

  protected moved(event: PointerEvent): void {
    if (!this.start || event.pointerId !== this.start.id) return;
    const dx = event.clientX - this.start.x;
    const dy = event.clientY - this.start.y;
    if (!this.holding) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      // Up or down first: the page scrolls (touch-action) and the card stays
      if (Math.abs(dx) <= Math.abs(dy)) {
        this.start = null;
        return;
      }
      this.holding = true;
      this.capture(event.pointerId);
    }
    this.offset.set(this.allowed(dx) ? dx : dx * RESISTANCE);
  }

  protected released(event: PointerEvent): void {
    if (!this.start || event.pointerId !== this.start.id) return;
    const dx = event.clientX - this.start.x;
    const dy = event.clientY - this.start.y;
    const speed = Math.abs(dx) / Math.max(event.timeStamp - this.start.time, 1);
    // A card held sideways was decided on already: it showed the finger the
    // way, so the way counts, however the finger drifted up or down since
    const sideways = this.holding || Math.abs(dx) >= 2 * Math.abs(dy);
    this.start = null;
    this.holding = false;

    const farOrFast = Math.abs(dx) >= DISTANCE || (Math.abs(dx) >= FLICK_DISTANCE && speed >= FLICK_SPEED);
    if (sideways && farOrFast && this.allowed(dx)) this.leave(dx < 0 ? 'next' : 'back');
    else this.settle();
  }

  protected cancelled(): void {
    // The browser took the touch over, to scroll
    this.start = null;
    this.holding = false;
    this.settle();
  }

  /** The card keeps getting the finger even when it leaves the card's edge. */
  private capture(pointerId: number): void {
    try {
      this.card().nativeElement.setPointerCapture(pointerId);
    } catch {
      // The pointer is gone already (lifted, or made up by a test): nothing to hold on to
    }
  }

  private allowed(dx: number): boolean {
    return dx < 0 ? this.canGoNext() : this.canGoBack();
  }

  /**
   * The swipe is told at once, so the page never lags behind what it shows
   * (a key pressed while a card flies out moves on from the new card). The
   * card that flies out is a picture of the old one, a copy of its elements
   * that nothing else touches; it goes with this component if that goes first.
   */
  private leave(direction: SwipeDirection): void {
    const element = this.card().nativeElement;
    const from = this.transform();
    this.offset.set(0);

    if (this.animated(element)) {
      const side = direction === 'next' ? -1 : 1;
      const picture = element.cloneNode(true) as HTMLElement;
      picture.classList.add('leaving');
      picture.inert = true;
      picture.setAttribute('aria-hidden', 'true');
      this.host.nativeElement.append(picture);
      const out = picture.animate([{ transform: from ?? 'none' }, { transform: `translateX(${side * 120}vw) rotate(${side * 15}deg)` }], {
        duration: LEAVE_MS,
        easing: 'ease-in',
        fill: 'forwards',
      });
      out.onfinish = () => picture.remove();
      // Once the next card is drawn, it comes up from the stack
      afterNextRender(
        () =>
          element.animate(
            [
              { opacity: 0, transform: 'translateY(0.75rem) scale(0.96)' },
              { opacity: 1, transform: 'none' },
            ],
            { duration: ENTER_MS, easing: 'ease-out' },
          ),
        { injector: this.injector },
      );
    }

    this.swiped.emit(direction);
  }

  private settle(): void {
    const element = this.card().nativeElement;
    const from = this.transform();
    this.offset.set(0);
    if (from && this.animated(element)) {
      element.animate([{ transform: from }, { transform: 'none' }], { duration: SETTLE_MS, easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)' });
    }
  }

  private animated(element: HTMLElement): boolean {
    return typeof element.animate === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
}
