import { afterNextRender, Component, effect, ElementRef, input, linkedSignal, output, untracked, viewChild } from '@angular/core';
import { form, FormField, FormRoot, maxLength, required, validate } from '@angular/forms/signals';
import { LEARN_LABEL_COLORS, type LearnLabelColor, type LearnLabelInput } from '@jost/models';

/**
 * Name and colour of a label, for a new one and for changing one. The
 * limits are the API's (learn-schema.ts).
 */
@Component({
  selector: 'jost-label-form',
  imports: [FormField, FormRoot],
  templateUrl: './label-form.component.html',
  styleUrl: './label-form.component.scss',
})
export class LabelFormComponent {
  readonly initial = input.required<LearnLabelInput>();
  readonly submitLabel = input('Save');
  readonly busy = input(false);
  /** Ids must be unique on the page, so each form gets its own prefix. */
  readonly idPrefix = input('label');
  /** A new label's form stays; an edit can be left. */
  readonly cancellable = input(true);
  /** Puts the keyboard into the name when the form appears in place of something. */
  readonly focusName = input(false);

  readonly submitted = output<LearnLabelInput>();
  readonly cancelled = output<void>();

  protected readonly colors = LEARN_LABEL_COLORS;
  protected readonly model = linkedSignal<LearnLabelInput>(() => ({ ...this.initial() }));

  protected readonly label = form(this.model, path => {
    required(path.name, { message: 'Give the label a name.' });
    // Spaces alone are no name: the API trims them away
    validate(path.name, ({ value }) => (value().trim() === '' && value() !== '' ? { kind: 'blank', message: 'Give the label a name.' } : null));
    maxLength(path.name, 40, { message: 'At most 40 characters.' });
  });

  private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('nameInput');

  constructor() {
    // New starting values (the new-label form after a save) start a fresh
    // form: an untouched empty name shows no error
    effect(() => {
      this.initial();
      untracked(() => this.label().reset());
    });
    afterNextRender(() => {
      if (this.focusName()) this.nameInput().nativeElement.focus();
    });
  }

  protected colorName(color: LearnLabelColor): string {
    return color[0].toUpperCase() + color.slice(1);
  }

  protected save(): void {
    if (this.label().invalid()) {
      this.label().markAsTouched();
      return;
    }
    const { name, color } = this.model();
    this.submitted.emit({ name: name.trim(), color });
  }
}
