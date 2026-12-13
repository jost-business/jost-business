import { afterNextRender, Component, ElementRef, input, linkedSignal, output, viewChild } from '@angular/core';
import { form, FormField, FormRoot, maxLength, pattern, required } from '@angular/forms/signals';

/** What the user tells about a recording. Empty link and creator are null. */
export interface SourceDetails {
  title: string;
  reelUrl: string | null;
  creator: string | null;
}

interface DetailsModel {
  title: string;
  reelUrl: string;
  creator: string;
}

/**
 * Title, reel link and creator of a recording, for a new one and for editing
 * one. The limits are the API's (learn-schema.ts), so what passes here is
 * accepted there.
 */
@Component({
  selector: 'jost-source-details-form',
  imports: [FormField, FormRoot],
  templateUrl: './source-details-form.component.html',
  styleUrl: './source-details-form.component.scss',
})
export class SourceDetailsFormComponent {
  /** What the fields start with. */
  readonly initial = input.required<SourceDetails>();
  readonly submitLabel = input('Save');
  /** While the parent saves: the button waits. */
  readonly busy = input(false);
  /** Ids must be unique on the page, so each form gets its own prefix. */
  readonly idPrefix = input('source');
  /** Puts the keyboard into the title when the form appears in place of something. */
  readonly focusTitle = input(false);

  readonly submitted = output<SourceDetails>();
  readonly cancelled = output<void>();

  protected readonly model = linkedSignal<DetailsModel>(() => {
    const { title, reelUrl, creator } = this.initial();
    return { title, reelUrl: reelUrl ?? '', creator: creator ?? '' };
  });

  protected readonly details = form(this.model, path => {
    required(path.title, { message: 'Give the recording a title.' });
    maxLength(path.title, 120, { message: 'At most 120 characters.' });
    pattern(path.reelUrl, /^(https:\/\/\S+)?$/, { message: 'A link starting with https://' });
    maxLength(path.reelUrl, 500, { message: 'At most 500 characters.' });
    maxLength(path.creator, 80, { message: 'At most 80 characters.' });
  });

  private readonly titleInput = viewChild.required<ElementRef<HTMLInputElement>>('titleInput');

  constructor() {
    afterNextRender(() => {
      if (this.focusTitle()) this.titleInput().nativeElement.focus();
    });
  }

  protected save(): void {
    if (this.details().invalid()) {
      this.details().markAsTouched();
      return;
    }
    const { title, reelUrl, creator } = this.model();
    this.submitted.emit({ title: title.trim(), reelUrl: reelUrl.trim() || null, creator: creator.trim() || null });
  }
}
