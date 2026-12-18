import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { form, FormField, FormRoot, maxLength, pattern, required } from '@angular/forms/signals';
import { LEARN_LANGUAGES, type LearnLabelDto, type LearnLanguage } from '@jost/models';
import { type LabelChoice, LabelPickerComponent } from '../label-picker/label-picker.component';

export interface WishText {
  meaning: string;
  labelIds: number[];
}

/** No line breaks or other control characters, like the API (learn-schema.ts). */
const ONE_LINE = /^[^\p{Cc}]*$/u;

/**
 * Asking for a word of a set by its English meaning (ADR 0014); a speaker
 * of the set says it later. Starts empty again whenever `resetKey` changes,
 * that is, once the wish is saved.
 */
@Component({
  selector: 'jost-wish-form',
  imports: [FormField, FormRoot, LabelPickerComponent],
  templateUrl: './wish-form.component.html',
  styleUrl: './wish-form.component.scss',
})
export class WishFormComponent {
  readonly language = input.required<LearnLanguage>();
  readonly labels = input<readonly LearnLabelDto[]>([]);
  readonly busy = input(false);
  /** Why the last wish was refused, e.g. the set has the word already. */
  readonly error = input<string | null>(null);
  readonly resetKey = input(0);

  readonly wished = output<WishText>();

  protected readonly languageName = computed(() => LEARN_LANGUAGES[this.language()].name);

  protected readonly model = linkedSignal<number, WishText>({ source: this.resetKey, computation: () => ({ meaning: '', labelIds: [] }) });

  protected readonly wish = form(this.model, path => {
    required(path.meaning, { message: 'Write the word in English.' });
    maxLength(path.meaning, 200, { message: 'At most 200 characters.' });
    pattern(path.meaning, ONE_LINE, { message: 'One line only.' });
  });

  protected pick({ selected }: LabelChoice): void {
    this.model.update(model => ({ ...model, labelIds: selected }));
  }

  protected send(): void {
    if (this.wish().invalid()) {
      this.wish().markAsTouched();
      return;
    }
    const { meaning, labelIds } = this.model();
    this.wished.emit({ meaning: meaning.trim(), labelIds });
  }
}
