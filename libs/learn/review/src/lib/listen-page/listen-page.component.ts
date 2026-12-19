import { afterRenderEffect, Component, computed, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { LEARN_LANGUAGES } from '@jost/models';
import { CHOICE_COUNT, chosenSet, labelIdsFrom, LabelStore, LanguageStore, listenPageEvents, ListenStore } from '@jost/learn/state';
import { AnswerChoicesComponent, LabelFilterComponent, SwipeCardComponent } from '@jost/learn/ui';
import { AccessStore } from '@jost/shared';
import { handlesSpace, isPageKey, isTyping } from '../keys';

/**
 * Hearing a card and picking its meaning among four (ADR 0016), outside the
 * schedule. Keys: Space plays the clip again, 1–4 pick a meaning, → moves on
 * (skipping a question not answered), ← goes back to look at the questions
 * passed; on a phone a swipe to the left or right does the same. A card
 * answered wrongly comes again at the end of the round.
 */
@Component({
  selector: 'jost-listen-page',
  imports: [RouterLink, AnswerChoicesComponent, LabelFilterComponent, SwipeCardComponent],
  templateUrl: './listen-page.component.html',
  styleUrl: './listen-page.component.scss',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class ListenPageComponent {
  protected readonly store = inject(ListenStore);
  protected readonly labels = inject(LabelStore);
  protected readonly language = inject(LanguageStore);
  protected readonly languages = LEARN_LANGUAGES;
  protected readonly choiceCount = CHOICE_COUNT;
  private readonly capture = inject(AccessStore).decision('can_capture', () => chosenSet(this.language.chosen()));
  /** Undefined until the answer is there: the empty state waits for it, so its text does not change under a screen reader. */
  protected readonly captureDecision = computed(() => (this.language.status() === 'ready' ? this.capture() : undefined));
  protected readonly dispatch = injectDispatch(listenPageEvents);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly questionArea = viewChild<ElementRef<HTMLElement>>('questionArea');
  private readonly nextButton = viewChild<ElementRef<HTMLButtonElement>>('nextButton');
  private readonly endHeading = viewChild<ElementRef<HTMLElement>>('endHeading');
  private readonly retryButton = viewChild<ElementRef<HTMLButtonElement>>('retryButton');
  /** The user moved the page on: the keyboard follows once it shows the result. Not when the page just opened. */
  private movedOn = false;
  /** A meaning was just picked: the keyboard goes on to Next. */
  private picked = false;

  constructor() {
    this.dispatch.opened({ labelIds: labelIdsFrom(inject(ActivatedRoute).snapshot.queryParamMap.get('labels')) });
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());

    // The meaning buttons are disabled once one is picked: the keyboard goes
    // on to Next, which a screen reader reaches right after the verdict
    afterRenderEffect(() => {
      this.store.chosen();
      if (!this.picked) return;
      this.nextButton()?.nativeElement.focus();
      this.picked = false;
    });
    // What the user acted on may go away: the keyboard goes to what shows now
    afterRenderEffect(() => {
      this.store.shown();
      const status = this.store.status();
      if (!this.movedOn || status === 'loading') return;
      (this.questionArea() ?? this.endHeading() ?? this.retryButton())?.nativeElement.focus();
      this.movedOn = false;
    });
  }

  protected choose(meaning: string): void {
    if (this.store.answered() || this.store.reviewing()) return;
    this.picked = true;
    this.dispatch.answerChosen({ meaning });
  }

  protected next(): void {
    this.movedOn = true;
    this.dispatch.movedOn();
  }

  protected back(): void {
    if (this.store.shownIndex() === 0) return;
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

  protected onKey(event: KeyboardEvent): void {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
    // Keys on the rest of the site (header, the update notice) are theirs
    if (!isPageKey(event, this.host.nativeElement)) return;
    const question = this.store.status() === 'ready' ? this.store.shown() : undefined;
    if (!question) return;

    const picked = Number(event.key);
    if (Number.isInteger(picked) && picked >= 1 && picked <= question.choices.length) {
      event.preventDefault();
      this.choose(question.choices[picked - 1]);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.next();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.back();
    } else if (event.key === ' ') {
      if (handlesSpace(event.target)) return;
      event.preventDefault();
      this.dispatch.clipPlayed({ url: question.card.clipUrl });
    }
  }
}
