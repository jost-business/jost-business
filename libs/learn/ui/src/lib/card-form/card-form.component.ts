import { Component, input, linkedSignal, output } from '@angular/core';
import { form, FormField, FormRoot, maxLength, pattern, required } from '@angular/forms/signals';

/** What a card says. Empty usage and example are null. */
export interface CardText {
  front: string;
  back: string;
  usage: string | null;
  example: string | null;
}

interface CardModel {
  front: string;
  back: string;
  usage: string;
  example: string;
}

/** No line breaks or other control characters, like the API (learn-schema.ts). */
const ONE_LINE = /^[^\p{Cc}]*$/u;

/**
 * The text of a card: the Darija word in Arabizi, its English meaning, and
 * optionally how it is used and an example. Starts again from `initial`
 * whenever the parent gives a new one, e.g. after "Save & next".
 */
@Component({
  selector: 'jost-card-form',
  imports: [FormField, FormRoot],
  templateUrl: './card-form.component.html',
  styleUrl: './card-form.component.scss',
})
export class CardFormComponent {
  readonly initial = input.required<CardText>();
  readonly submitLabel = input('Save');
  /** While the parent saves: the button waits. */
  readonly busy = input(false);
  /** Shows a Cancel button, for changing a card that exists. */
  readonly cancellable = input(false);
  /** Ids must be unique on the page. */
  readonly idPrefix = input('card');

  readonly submitted = output<CardText>();
  readonly cancelled = output<void>();

  protected readonly model = linkedSignal<CardModel>(() => {
    const { front, back, usage, example } = this.initial();
    return { front, back, usage: usage ?? '', example: example ?? '' };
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

  protected save(): void {
    if (this.card().invalid()) {
      this.card().markAsTouched();
      return;
    }
    const { front, back, usage, example } = this.model();
    this.submitted.emit({ front: front.trim(), back: back.trim(), usage: usage.trim() || null, example: example.trim() || null });
  }
}
