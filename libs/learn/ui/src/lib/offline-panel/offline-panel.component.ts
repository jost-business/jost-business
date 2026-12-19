import { Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { LEARN_LANGUAGES, type LearnLanguage } from '@jost/models';

/**
 * Saves the cards of a language for learning without a connection
 * (ADR 0018): what is saved, how far saving has come, and a button to save
 * or update. Saving needs a connection; the button waits for one, and for
 * another language being saved.
 */
@Component({
  selector: 'jost-offline-panel',
  imports: [DatePipe],
  templateUrl: './offline-panel.component.html',
  styleUrl: './offline-panel.component.scss',
})
export class OfflinePanelComponent {
  readonly language = input.required<LearnLanguage>();
  /** What is saved of the language, if anything. */
  readonly saved = input<{ savedAt: Date; cards: number }>();
  /** While saving: clips there of all (0 of 0 while the cards are fetched). */
  readonly saving = input<{ done: number; total: number } | null>(null);
  readonly error = input<string | null>(null);
  readonly online = input(true);
  /** Another language is being saved: one at a time. */
  readonly busy = input(false);

  readonly saveChosen = output<void>();

  protected readonly name = computed(() => LEARN_LANGUAGES[this.language()].name);
}
