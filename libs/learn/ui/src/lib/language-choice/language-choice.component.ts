import { Component, input, output } from '@angular/core';
import { LEARN_LANGUAGE_CODES, LEARN_LANGUAGES, type LearnLanguage } from '@jost/models';

/**
 * The languages of the catalog, each to learn or not (ADR 0019). A change
 * shows once it is saved: a box ticks or unticks when `learns` says so. The
 * last language learned cannot be left.
 */
@Component({
  selector: 'jost-language-choice',
  templateUrl: './language-choice.component.html',
  styleUrl: './language-choice.component.scss',
})
export class LanguageChoiceComponent {
  readonly learns = input.required<LearnLanguage[]>();
  /** A language being joined or left: every box waits for it. */
  readonly changing = input<LearnLanguage | null>(null);
  readonly error = input<string | null>(null);

  readonly joined = output<LearnLanguage>();
  readonly left = output<LearnLanguage>();

  protected readonly languages = LEARN_LANGUAGE_CODES.map(code => ({ code, ...LEARN_LANGUAGES[code] }));

  protected toggled(language: LearnLanguage, box: HTMLInputElement): void {
    const learned = this.learns().includes(language);
    // The box follows what is saved, not the click: it changes when `learns` does
    box.checked = learned;
    // Waiting for a change: not `disabled`, which would throw the keyboard's focus out of the group
    if (this.changing() !== null) return;
    if (learned) this.left.emit(language);
    else this.joined.emit(language);
  }
}
