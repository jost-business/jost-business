import { afterRenderEffect, Component, computed, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import type { LearnRating } from '@jost/models';
import { chosenSet, labelIdsFrom, LabelStore, LanguageStore, reviewPageEvents, ReviewStore, type LearnQueueCard } from '@jost/learn/state';
import { CardFaceComponent, LabelFilterComponent, RatingButtonsComponent } from '@jost/learn/ui';
import { AccessStore } from '@jost/shared';
import { handlesSpace, isTyping } from '../keys';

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
  protected readonly language = inject(LanguageStore);
  private readonly capture = inject(AccessStore).decision('can_capture', () => chosenSet(this.language.chosen()));
  /** Undefined until the answer is there: the empty state waits for it, so its text does not change under a screen reader. */
  /** How much of the round is rated, in percent: the bar under "N to go". */
  protected readonly done = computed(() => {
    const round = this.store.round().length;
    return round > 0 ? ((round - this.store.queue().length) / round) * 100 : 0;
  });
  protected readonly captureDecision = computed(() => (this.language.status() === 'ready' ? this.capture() : undefined));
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
      if (handlesSpace(event.target)) return;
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
