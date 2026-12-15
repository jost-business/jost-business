import { afterRenderEffect, Component, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { browsePageEvents, BrowseStore, LabelStore } from '@jost/learn/state';
import { CardFaceComponent, LabelFilterComponent } from '@jost/learn/ui';
import { isTyping, labelIdsFrom } from '../keys';

/** A swipe moves on or back once the finger went this far sideways (CSS pixels). */
const SWIPE = 50;

/**
 * Going through the cards without rating them (ADR 0009): guess, show the
 * answer, move on or back. Keys: Space plays the clip again, 5 shows the
 * answer, → and ← move; on a phone a swipe moves.
 */
@Component({
  selector: 'jost-browse-page',
  imports: [RouterLink, CardFaceComponent, LabelFilterComponent],
  templateUrl: './browse-page.component.html',
  styleUrl: './browse-page.component.scss',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class BrowsePageComponent {
  protected readonly store = inject(BrowseStore);
  protected readonly labels = inject(LabelStore);
  protected readonly dispatch = injectDispatch(browsePageEvents);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cardArea = viewChild<ElementRef<HTMLElement>>('cardArea');
  private readonly endHeading = viewChild<ElementRef<HTMLElement>>('endHeading');
  private readonly retryButton = viewChild<ElementRef<HTMLButtonElement>>('retryButton');
  /** The user moved the page on: the keyboard follows once it shows the result. Not when the page just opened. */
  private movedOn = false;
  private swipeStart: { x: number; y: number } | null = null;

  constructor() {
    this.dispatch.opened({ labelIds: labelIdsFrom(inject(ActivatedRoute).snapshot.queryParamMap.get('labels')) });
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());

    // What the user acted on may go away (the last card, "Try again",
    // "Shuffle and start again"): the keyboard goes to what shows now,
    // instead of falling back to the page top. "Show answer" is left to the
    // card, which puts the keyboard on the answer: Space then still plays
    afterRenderEffect(() => {
      // Both read every time, so either change runs this again
      this.store.current();
      const status = this.store.status();
      if (!this.movedOn || status === 'loading') return;
      (this.cardArea() ?? this.endHeading() ?? this.retryButton())?.nativeElement.focus();
      this.movedOn = false;
    });
  }

  protected show(): void {
    this.dispatch.answerShown();
  }

  protected next(): void {
    if (this.store.isFinished()) return;
    this.movedOn = true;
    this.dispatch.movedOn();
  }

  protected back(): void {
    if (this.store.isFirst()) return;
    this.movedOn = true;
    this.dispatch.wentBack();
  }

  protected reshuffle(): void {
    this.movedOn = true;
    this.dispatch.reshuffled();
  }

  protected retry(): void {
    this.movedOn = true;
    this.dispatch.retried();
  }

  protected swipeStarted(event: PointerEvent): void {
    // Fingers and pens only: with a mouse, dragging selects the text
    this.swipeStart = event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY };
  }

  protected swipeCancelled(): void {
    this.swipeStart = null;
  }

  protected swipeEnded(event: PointerEvent): void {
    if (!this.swipeStart) return;
    const dx = event.clientX - this.swipeStart.x;
    const dy = event.clientY - this.swipeStart.y;
    this.swipeStart = null;
    // Mostly sideways: a scroll down the page is no swipe
    if (Math.abs(dx) < SWIPE || Math.abs(dx) < 2 * Math.abs(dy)) return;
    // The card goes the way the finger moves: to the left brings the next one
    if (dx < 0) this.next();
    else this.back();
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
    // Keys on the rest of the site (header, the update notice) are theirs
    if (event.target instanceof Node && event.target !== this.host.nativeElement.ownerDocument.body && !this.host.nativeElement.contains(event.target)) return;
    // While other cards load, the old ones are not on screen any more
    const card = this.store.status() === 'ready' ? this.store.current() : undefined;

    if (event.key === 'ArrowRight' && card) {
      event.preventDefault();
      this.next();
    } else if (event.key === 'ArrowLeft' && this.store.status() === 'ready') {
      event.preventDefault();
      this.back();
    } else if (event.key === ' ' && card) {
      // A focused button handles Space itself, as a click
      if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) return;
      event.preventDefault();
      this.dispatch.clipPlayed({ url: card.clipUrl });
    } else if (event.key === '5' && card && !this.store.revealed()) {
      event.preventDefault();
      this.show();
    }
  }
}
