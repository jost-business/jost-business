import { Component, computed, DestroyRef, inject } from '@angular/core';
import { injectDispatch } from '@ngrx/signals/events';
import { chosenSet, LabelStore, LanguageStore, recordPageEvents, RecordStore } from '@jost/learn/state';
import { WishRecorderComponent } from '@jost/learn/ui';
import { AccessStore } from '@jost/shared';

/**
 * Recording word wishes (ADR 0014), made for the phone: a speaker sees the
 * words waiting for their voice, writes each in its language and records
 * it. The list follows what the others do at once.
 */
@Component({
  selector: 'jost-record-page',
  imports: [WishRecorderComponent],
  templateUrl: './record-page.component.html',
  styleUrl: './record-page.component.scss',
})
export class RecordPageComponent {
  protected readonly store = inject(RecordStore);
  protected readonly labels = inject(LabelStore);
  private readonly language = inject(LanguageStore);
  protected readonly dispatch = injectDispatch(recordPageEvents);
  private readonly recordsChosen = inject(AccessStore).decision('can_record', () => chosenSet(this.language.chosen()));

  /**
   * The wishes of the language chosen, when the account may record it (an
   * editor switching between sets). Otherwise all it may record: someone who
   * learns German and speaks Darija has German chosen and records Darija.
   * Undefined until the answer is there, so no other language flashes up.
   */
  protected readonly shown = computed(() => {
    // Without the languages (they failed to load) there is no choice to follow
    if (this.language.status() === 'idle' || this.language.status() === 'loading') return undefined;
    const chosen = this.language.chosen();
    const records = chosen ? this.recordsChosen() : false;
    if (records === undefined) return undefined;
    return records ? this.store.toRecord().filter(wish => wish.language === chosen) : this.store.toRecord();
  });

  /** Another wish has the microphone, or its take is being saved. */
  protected readonly busy = computed(() => this.store.microphone() !== 'idle' || this.store.saving());

  constructor() {
    this.dispatch.opened();
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());
  }

  protected wordsWaiting(count: number): string {
    if (count === 0) return 'No word waits for your voice.';
    return count === 1 ? '1 word waits for your voice.' : `${count} words wait for your voice.`;
  }
}
