import { Component, computed, DestroyRef, inject } from '@angular/core';
import { injectDispatch } from '@ngrx/signals/events';
import { LEARN_LANGUAGES } from '@jost/models';
import { chosenSet, LabelStore, LanguageStore, wishesPageEvents, WishesStore } from '@jost/learn/state';
import { WishFormComponent, WishListComponent, WishRecorderComponent } from '@jost/learn/ui';
import { AccessStore } from '@jost/shared';

/**
 * Word wishes (ADR 0014), made for the phone. A learner asks for words of
 * the chosen set by their English meaning; a speaker sees the words waiting
 * for their voice in every set they speak, writes each in its language and
 * records it. Both lists follow what the others do at once.
 */
@Component({
  selector: 'jost-wishes-page',
  imports: [WishFormComponent, WishListComponent, WishRecorderComponent],
  templateUrl: './wishes-page.component.html',
  styleUrl: './wishes-page.component.scss',
})
export class WishesPageComponent {
  protected readonly store = inject(WishesStore);
  protected readonly labels = inject(LabelStore);
  protected readonly language = inject(LanguageStore);
  protected readonly dispatch = injectDispatch(wishesPageEvents);
  /** Speakers and editors of the chosen set know its words: they may write one ahead. */
  protected readonly writesWord = inject(AccessStore).can('can_record', () => chosenSet(this.language.chosen()));

  protected readonly chosenName = computed(() => {
    const chosen = this.language.chosen();
    return chosen ? LEARN_LANGUAGES[chosen].name : null;
  });

  /** Another wish has the microphone, or its take is being saved. */
  protected readonly busy = computed(() => this.store.microphone() !== 'idle' || this.store.saving());

  constructor() {
    this.dispatch.opened();
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());
  }

  protected wordsWaiting(count: number): string {
    return count === 1 ? '1 word waits for your voice' : `${count} words wait for your voice`;
  }
}
