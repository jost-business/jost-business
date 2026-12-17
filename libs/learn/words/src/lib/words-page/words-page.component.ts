import { Component, computed, DestroyRef, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { LabelStore, labelIdsFrom, wordsPageEvents, WordsStore } from '@jost/learn/state';
import { LabelFilterComponent, WordListComponent } from '@jost/learn/ui';
import { AccessStore } from '@jost/shared';

/**
 * Every word captured so far, to look up what is there before capturing a
 * word again from another reel. Search and the label filter narrow it.
 */
@Component({
  selector: 'jost-words-page',
  imports: [RouterLink, LabelFilterComponent, WordListComponent],
  templateUrl: './words-page.component.html',
  styleUrl: './words-page.component.scss',
})
export class WordsPageComponent {
  protected readonly store = inject(WordsStore);
  protected readonly labels = inject(LabelStore);
  protected readonly dispatch = injectDispatch(wordsPageEvents);
  /**
   * Whether the words' labels may change: can_edit on a card is the set's
   * editor (ADR 0013), so one question on the set answers it for every word,
   * instead of one per card.
   */
  protected readonly editDecision = inject(AccessStore).decision('can_capture', { type: 'set', id: 'darija' });
  protected readonly canEdit = computed(() => this.editDecision() === true);

  constructor() {
    this.dispatch.opened({ labelIds: labelIdsFrom(inject(ActivatedRoute).snapshot.queryParamMap.get('labels')) });
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());
  }

  protected count(shown: number, all: number): string {
    const words = (n: number) => (n === 1 ? '1 word' : `${n} words`);
    return shown === all ? words(all) : `${shown} of ${words(all)}`;
  }
}
