import { Component, input, output } from '@angular/core';
import { LEARN_LANGUAGES, type LearnLanguage } from '@jost/models';

/**
 * Which language the learn pages show (ADR 0013), for accounts with more
 * than one set. Buttons that say whether they are on (aria-pressed), not
 * radios: the choice shows once it is saved, so a click must not change
 * what is on before that.
 */
@Component({
  selector: 'jost-language-switch',
  templateUrl: './language-switch.component.html',
  styleUrl: './language-switch.component.scss',
})
export class LanguageSwitchComponent {
  readonly languages = input.required<readonly LearnLanguage[]>();
  readonly chosen = input.required<LearnLanguage | null>();
  /** A choice is on its way: no other until it is answered. */
  readonly saving = input(false);

  readonly languageChosen = output<LearnLanguage>();

  protected readonly names = LEARN_LANGUAGES;

  protected choose(language: LearnLanguage): void {
    if (language !== this.chosen() && !this.saving()) this.languageChosen.emit(language);
  }
}
