import { Component, computed, DestroyRef, inject } from '@angular/core';
import { injectDispatch } from '@ngrx/signals/events';
import { LEARN_LANGUAGES } from '@jost/models';
import { chosenSet, LabelStore, LanguageStore, wishesPageEvents, WishesStore } from '@jost/learn/state';
import { WishFormComponent, WishListComponent } from '@jost/learn/ui';
import { AccessStore } from '@jost/shared';

/**
 * Word wishes (ADR 0014). A learner asks for words of the chosen set by
 * their English meaning and sees their own wait for a speaker; its speakers
 * and editors write words ahead and see every open wish of the set. The list
 * follows what the others do at once. Recording is the Record page's.
 */
@Component({
  selector: 'jost-wishes-page',
  imports: [WishFormComponent, WishListComponent],
  templateUrl: './wishes-page.component.html',
  styleUrl: './wishes-page.component.scss',
})
export class WishesPageComponent {
  protected readonly store = inject(WishesStore);
  protected readonly labels = inject(LabelStore);
  protected readonly language = inject(LanguageStore);
  protected readonly dispatch = injectDispatch(wishesPageEvents);
  /**
   * Speakers and editors of the chosen set know its words: they may write one
   * ahead, and they see all its wishes, not only their own (wish#can_view).
   */
  protected readonly recordsSet = inject(AccessStore).decision('can_record', () => chosenSet(this.language.chosen()));

  protected readonly chosenName = computed(() => {
    const chosen = this.language.chosen();
    return chosen ? LEARN_LANGUAGES[chosen].name : null;
  });

  constructor() {
    this.dispatch.opened();
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());
  }
}
