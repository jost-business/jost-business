import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { form, FormField, FormRoot, maxLength, pattern, required } from '@angular/forms/signals';
import { LEARN_LANGUAGES, type LearnLabelDto, type LearnLanguage } from '@jost/models';
import { type LabelChoice, LabelPickerComponent } from '../label-picker/label-picker.component';

export interface WishText {
  meaning: string;
  labelIds: number[];
  /** The word in the set's language, written ahead; each of these null when left empty. */
  front: string | null;
  usage: string | null;
  example: string | null;
}

interface WishModel {
  meaning: string;
  labelIds: number[];
  front: string;
  usage: string;
  example: string;
}

/** No line breaks or other control characters, like the API (learn-schema.ts). */
const ONE_LINE = /^[^\p{Cc}]*$/u;

/**
 * Asking for a word of a set by its English meaning (ADR 0014); a speaker
 * of the set says it later. Who speaks or edits the set (`writesWord`) may
 * write the word, how it is used and an example ahead, at a computer, so the
 * speaker only has to say it. Starts empty again whenever `resetKey`
 * changes, that is, once the wish is saved.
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
  /** Whether the word fields are offered: to the set's speakers and editors, who know the word. */
  readonly writesWord = input(false);

  readonly wished = output<WishText>();

  protected readonly languageInfo = computed(() => LEARN_LANGUAGES[this.language()]);
  protected readonly languageName = computed(() => this.languageInfo().name);

  // Empty again once a wish is saved, and when the language changes: a word
  // typed for one set must not be sent as the word of another
  private readonly formKey = computed(() => `${this.language()} ${this.resetKey()}`);

  protected readonly model = linkedSignal<string, WishModel>({
    source: this.formKey,
    computation: () => ({ meaning: '', labelIds: [], front: '', usage: '', example: '' }),
  });

  protected readonly wish = form(this.model, path => {
    required(path.meaning, { message: 'Write the word in English.' });
    maxLength(path.meaning, 200, { message: 'At most 200 characters.' });
    pattern(path.meaning, ONE_LINE, { message: 'One line only.' });
    maxLength(path.front, 200, { message: 'At most 200 characters.' });
    pattern(path.front, ONE_LINE, { message: 'One line only.' });
    maxLength(path.usage, 1000, { message: 'At most 1000 characters.' });
    maxLength(path.example, 1000, { message: 'At most 1000 characters.' });
  });

  protected pick({ selected }: LabelChoice): void {
    this.model.update(model => ({ ...model, labelIds: selected }));
  }

  protected send(): void {
    if (this.wish().invalid()) {
      this.wish().markAsTouched();
      return;
    }
    const { meaning, labelIds, front, usage, example } = this.model();
    // Hidden fields send nothing, should access change while something is typed
    const writes = this.writesWord();
    this.wished.emit({
      meaning: meaning.trim(),
      labelIds,
      front: (writes && front.trim()) || null,
      usage: (writes && usage.trim()) || null,
      example: (writes && example.trim()) || null,
    });
  }
}
