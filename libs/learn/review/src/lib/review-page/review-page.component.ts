import { afterRenderEffect, Component, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import type { LearnRating } from '@jost/models';
import { LabelStore, type LearnQueueCard, ReviewStore, reviewPageEvents } from '@jost/learn/state';
import { CardFaceComponent, LabelFilterComponent, RatingButtonsComponent } from '@jost/learn/ui';

const RATING_KEYS: Record<string, LearnRating> = { '1': 1, '2': 2, '3': 3, '4': 4 };

/**
 * A learning session (ADR 0006: everything the user does is an event): the
 * card with its clip, then its meaning, then how well it was known. With the
 * keyboard: Space plays the clip again, 5 shows the answer, 1–4 rate it.
 * Labels narrow the cards; a practice round goes through cards whether due
 * or not and leaves the schedule alone (ADR 0009).
 */
@Component({
  selector: 'jost-review-page',
  imports: [RouterLink, CardFaceComponent, LabelFilterComponent, RatingButtonsComponent],
  templateUrl: './review-page.component.html',
  styleUrl: './review-page.component.scss',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class ReviewPageComponent {
  protected readonly store = inject(ReviewStore);
  protected readonly labels = inject(LabelStore);
  protected readonly dispatch = injectDispatch(reviewPageEvents);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cardArea = viewChild<ElementRef<HTMLElement>>('cardArea');
  private readonly endHeading = viewChild<ElementRef<HTMLElement>>('endHeading');
  /** Set once the user moved the session on; the page does not grab the focus when it opens. */
  private movedOn = false;

  constructor() {
    // The filter lives in the address (?labels=2,5), so a bookmark keeps it
    this.dispatch.opened({ labelIds: labelIdsFrom(inject(ActivatedRoute).snapshot.queryParamMap.get('labels')) });
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());

    // What the user acted on goes away (the rating buttons, "Try again"):
    // the keyboard moves to the next card (not to its "Show answer", where
    // Space would reveal instead of playing the clip again) or to the end of
    // the session, instead of falling to the page top
    afterRenderEffect(() => {
      this.store.current();
      const target = this.cardArea() ?? this.endHeading();
      if (target && this.movedOn) target.nativeElement.focus();
    });
  }

  protected rate(card: LearnQueueCard, rating: LearnRating): void {
    this.movedOn = true;
    this.dispatch.cardRated({ card, rating });
  }

  protected retry(): void {
    this.movedOn = true;
    this.dispatch.retried();
  }

  /** The keyboard stays on the filter while the cards change below it. */
  protected filter(labelIds: number[]): void {
    this.movedOn = false;
    this.dispatch.labelsFiltered({ labelIds });
  }

  protected practise(): void {
    this.movedOn = true;
    this.dispatch.practiceStarted();
  }

  protected backToReview(): void {
    this.movedOn = true;
    this.dispatch.practiceEnded();
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
    // Keys on the rest of the site (header, the update notice) are theirs
    if (event.target instanceof Node && event.target !== this.host.nativeElement.ownerDocument.body && !this.host.nativeElement.contains(event.target)) return;
    const card = this.store.current();
    if (!card) return;

    if (event.key === ' ') {
      // A focused button handles Space itself, as a click
      if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) return;
      event.preventDefault();
      this.dispatch.clipPlayed({ url: card.clipUrl });
      return;
    }
    if (event.key === '5' && !this.store.revealed()) {
      event.preventDefault();
      this.dispatch.answerShown();
      return;
    }
    const rating = RATING_KEYS[event.key];
    if (rating && this.store.revealed()) {
      event.preventDefault();
      this.rate(card, rating);
    }
  }
}

/** "2,5" from the address; anything else there means no filter. */
function labelIdsFrom(param: string | null): number[] {
  if (!param || !/^[1-9]\d{0,9}(,[1-9]\d{0,9})*$/.test(param)) return [];
  return [...new Set(param.split(',').map(Number))];
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}
