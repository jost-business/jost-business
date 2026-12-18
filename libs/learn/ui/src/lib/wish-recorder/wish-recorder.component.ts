import { afterRenderEffect, Component, computed, effect, ElementRef, inject, input, linkedSignal, output, untracked, viewChild } from '@angular/core';
import { form, FormField, FormRoot, maxLength, pattern, required } from '@angular/forms/signals';
import { LEARN_LANGUAGES, type LearnLabelDto, type LearnWishDto } from '@jost/models';
import { LabelChipComponent } from '../label-chip/label-chip.component';

export type WishMicrophone = 'idle' | 'asking' | 'recording';

/** The wished word as the speaker writes it; empty usage and example are null. */
export interface RecordedWord {
  wishId: string;
  front: string;
  usage: string | null;
  example: string | null;
}

interface WordModel {
  front: string;
  usage: string;
  example: string;
}

const ONE_LINE = /^[^\p{Cc}]*$/u;

/**
 * One wish as a speaker sees it (ADR 0014): its English meaning, a field for
 * the word in the set's language, and the microphone. Record, listen to the
 * take, record again until it sounds right, then save: the take and the word
 * become the wish's card. One wish records at a time (`otherBusy`).
 */
@Component({
  selector: 'jost-wish-recorder',
  imports: [FormField, FormRoot, LabelChipComponent],
  templateUrl: './wish-recorder.component.html',
  styleUrl: './wish-recorder.component.scss',
})
export class WishRecorderComponent {
  readonly wish = input.required<LearnWishDto>();
  readonly labels = input<readonly LearnLabelDto[]>([]);
  /** Whether the take being recorded or kept is this wish's. */
  readonly active = input(false);
  /** Another wish is recording or saving: this one waits. */
  readonly otherBusy = input(false);
  readonly microphone = input<WishMicrophone>('idle');
  readonly take = input<Blob | null>(null);
  readonly saving = input(false);
  readonly error = input<string | null>(null);

  readonly started = output<{ wishId: string }>();
  readonly stopped = output<void>();
  readonly discarded = output<void>();
  readonly saved = output<RecordedWord>();

  protected readonly language = computed(() => LEARN_LANGUAGES[this.wish().language]);
  protected readonly id = computed(() => `wish-${this.wish().id}`);
  protected readonly chips = computed(() => this.labels().filter(label => this.wish().labelIds.includes(label.id)));

  /** What is shown of this wish's take; nothing while another wish has the microphone. */
  protected readonly mine = computed(() =>
    this.active() ? { microphone: this.microphone(), take: this.take() } : { microphone: 'idle' as const, take: null },
  );

  /** The take to listen to, as a URL of the browser's own memory, let go when the take changes. */
  protected readonly takeUrl = computed(() => {
    const take = this.mine().take;
    return take ? URL.createObjectURL(take) : null;
  });

  // A computed, not a plain function: linkedSignal recomputes whenever its
  // source is read anew, and the list is reloaded with new wish objects each
  // time anyone changes a wish. Only a computed stops at an equal id, so what
  // the speaker typed here stays.
  private readonly wishId = computed(() => this.wish().id);

  /** Starts from what the one who wished wrote ahead. */
  protected readonly model = linkedSignal<string, WordModel>({
    source: this.wishId,
    computation: () => {
      const { front, usage, example } = untracked(this.wish);
      return { front: front ?? '', usage: usage ?? '', example: example ?? '' };
    },
  });
  /** Notes written ahead are shown open, so the speaker sees what the card will say. */
  protected readonly notesAhead = computed(() => !!(this.wish().usage || this.wish().example));

  protected readonly word = form(this.model, path => {
    required(path.front, { message: 'Write the word as you say it.' });
    maxLength(path.front, 200, { message: 'At most 200 characters.' });
    pattern(path.front, ONE_LINE, { message: 'One line only.' });
    maxLength(path.usage, 1000, { message: 'At most 1000 characters.' });
    maxLength(path.example, 1000, { message: 'At most 1000 characters.' });
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly main = viewChild<ElementRef<HTMLButtonElement>>('main');

  constructor() {
    // The button just pressed leaves (Record becomes Stop, Stop becomes Save
    // card): its successor gets the focus, so a keyboard or screen reader
    // finds Stop while the microphone runs instead of starting over at the top
    let shown: string | undefined;
    afterRenderEffect(() => {
      const { microphone, take } = this.mine();
      const now = `${microphone} ${take ? 'take' : 'none'}`;
      const button = this.main()?.nativeElement;
      const focused = document.activeElement;
      const lost = !focused || focused === document.body || this.host.nativeElement.contains(focused);
      if (shown !== undefined && now !== shown && button && lost) button.focus();
      shown = now;
    });
    effect(onCleanup => {
      const url = this.takeUrl();
      onCleanup(() => {
        if (url) URL.revokeObjectURL(url);
      });
    });
  }

  protected save(): void {
    if (!this.mine().take || this.saving()) return;
    if (this.word().invalid()) {
      this.word().markAsTouched();
      return;
    }
    const { front, usage, example } = this.model();
    this.saved.emit({ wishId: this.wish().id, front: front.trim(), usage: usage.trim() || null, example: example.trim() || null });
  }
}
