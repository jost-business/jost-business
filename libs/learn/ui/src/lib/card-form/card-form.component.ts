import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { form, FormField, FormRoot, maxLength, pattern, required } from '@angular/forms/signals';
import { LEARN_LANGUAGES, type LearnLabelDto, type LearnLanguage, type LearnLanguageInfo } from '@jost/models';
import { type LabelChoice, LabelPickerComponent } from '../label-picker/label-picker.component';

/** What a card says, and its labels (ADR 0010). Empty usage and example are null. */
export interface CardText {
  front: string;
  back: string;
  usage: string | null;
  example: string | null;
  labelIds: number[];
}

interface CardModel {
  front: string;
  back: string;
  usage: string;
  example: string;
  labelIds: number[];
}

/** No line breaks or other control characters, like the API (learn-schema.ts). */
const ONE_LINE = /^[^\p{Cc}]*$/u;

/**
 * The text of a card: the word in its language (Darija in Arabizi), its English meaning, and
 * optionally how it is used and an example. Starts again from `initial`
 * whenever the parent gives a new one, e.g. after "Save & next".
 */
@Component({
  selector: 'jost-card-form',
  imports: [FormField, FormRoot, LabelPickerComponent],
  templateUrl: './card-form.component.html',
  styleUrl: './card-form.component.scss',
})
export class CardFormComponent {
  readonly initial = input.required<CardText>();
  /** All the user's labels, to pick the card's from. */
  readonly labels = input<LearnLabelDto[]>([]);
  readonly submitLabel = input('Save');
  /** While the parent saves: the button waits. */
  readonly busy = input(false);
  /** Shows a Cancel button, for changing a card that exists. */
  readonly cancellable = input(false);
  /** Ids must be unique on the page. */
  readonly idPrefix = input('card');
  /** The language of the card's set, which names its first field; "Word" while it is not known. */
  readonly language = input<LearnLanguage | null>(null);

  protected readonly languageInfo = computed<LearnLanguageInfo>(() => {
    const language = this.language();
    return language ? LEARN_LANGUAGES[language] : { name: 'Word', spelling: null, lang: '' };
  });

  readonly submitted = output<CardText>();
  readonly cancelled = output<void>();

  protected readonly model = linkedSignal<CardModel>(() => {
    const { front, back, usage, example, labelIds } = this.initial();
    return { front, back, usage: usage ?? '', example: example ?? '', labelIds };
  });

  protected readonly card = form(this.model, path => {
    required(path.front, { message: 'Write the word as you hear it.' });
    maxLength(path.front, 200, { message: 'At most 200 characters.' });
    pattern(path.front, ONE_LINE, { message: 'One line only.' });
    required(path.back, { message: 'Write what it means.' });
    maxLength(path.back, 200, { message: 'At most 200 characters.' });
    pattern(path.back, ONE_LINE, { message: 'One line only.' });
    maxLength(path.usage, 1000, { message: 'At most 1000 characters.' });
    maxLength(path.example, 1000, { message: 'At most 1000 characters.' });
  });

  protected pick({ selected }: LabelChoice): void {
    this.model.update(model => ({ ...model, labelIds: selected }));
  }

  protected save(): void {
    if (this.card().invalid()) {
      this.card().markAsTouched();
      return;
    }
    const { front, back, usage, example, labelIds } = this.model();
    this.submitted.emit({ front: front.trim(), back: back.trim(), usage: usage.trim() || null, example: example.trim() || null, labelIds });
  }
}
