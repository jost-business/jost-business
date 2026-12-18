import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LEARN_LANGUAGES, type LearnLabelDto, type LearnLanguage } from '@jost/models';
import { LabelChipComponent } from '../label-chip/label-chip.component';
import { type LabelChoice, LabelPickerComponent } from '../label-picker/label-picker.component';

/** A word as the list shows it; the learn state's LearnWord fits. */
export interface WordListItem {
  id: string;
  /** The set it belongs to (ADR 0013): its words are marked up in that language. */
  language: LearnLanguage;
  front: string;
  back: string;
  usage: string | null;
  example: string | null;
  sourceId: string | null;
  sourceTitle: string | null;
  labelIds: number[];
  clipUrl: string;
}

/** All the labels a word's card has from now on. */
export interface WordLabelsChange {
  id: string;
  labelIds: number[];
}

/**
 * Words with their meaning, to hear and to look through, and to label one
 * by one (ADR 0010). The recording each comes from links to where it is
 * changed or deleted.
 */
@Component({
  selector: 'jost-word-list',
  imports: [RouterLink, LabelChipComponent, LabelPickerComponent],
  templateUrl: './word-list.component.html',
  styleUrl: './word-list.component.scss',
  // Where the keyboard goes when the word it was on leaves the list
  host: { tabindex: '-1' },
})
export class WordListComponent {
  readonly words = input.required<readonly WordListItem[]>();
  protected readonly languages = LEARN_LANGUAGES;
  /** All labels, to show a word's by name and colour. */
  readonly labels = input<readonly LearnLabelDto[]>([]);
  /** Whether the words' labels may be changed here: editors of the set only. */
  readonly editable = input(false);

  readonly played = output<{ url: string }>();
  readonly labelsChanged = output<WordLabelsChange>();

  protected readonly labelById = computed(() => new Map(this.labels().map(label => [label.id, label])));
  /** The word the label dialog is open for, and its labels as ticked so far. */
  protected readonly labelling = signal<{ word: WordListItem; labelIds: number[] } | null>(null);
  private readonly labelDialog = viewChild.required<ElementRef<HTMLDialogElement>>('labelDialog');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** The word whose Labels button has the keyboard after its dialog closed. */
  private readonly focusedWord = signal<string | null>(null);

  constructor() {
    // New labels can take the word out of a filtered list once saved: the
    // keyboard then goes to the list instead of getting lost on the page
    effect(() => {
      const words = this.words();
      untracked(() => {
        const id = this.focusedWord();
        if (id && !words.some(word => word.id === id)) {
          this.focusedWord.set(null);
          this.host.nativeElement.focus();
        }
      });
    });
  }

  protected chooseLabels(word: WordListItem): void {
    this.labelling.set({ word, labelIds: word.labelIds });
    // Once its content is there: the keyboard lands on the first label, and the title names the dialog
    afterNextRender(() => this.labelDialog().nativeElement.showModal(), { injector: this.injector });
  }

  protected pick({ selected }: LabelChoice): void {
    this.labelling.update(labelling => labelling && { ...labelling, labelIds: selected });
  }

  protected saveLabels(event: SubmitEvent): void {
    event.preventDefault();
    const labelling = this.labelling();
    this.labelDialog().nativeElement.close();
    if (!labelling) return;
    // A label deleted meanwhile would make the API turn the whole change down
    const known = this.labelById();
    const labelIds = labelling.labelIds.filter(id => known.has(id));
    const before = labelling.word.labelIds.filter(id => known.has(id));
    const unchanged = labelIds.length === before.length && labelIds.every(id => before.includes(id));
    if (!unchanged) this.labelsChanged.emit({ id: labelling.word.id, labelIds });
  }

  /**
   * Back to the word's Labels button: Safari does not focus a button on a
   * click, so the dialog would not know where to return to.
   */
  protected returnFocus(): void {
    const id = this.labelling()?.word.id;
    this.labelling.set(null);
    if (!id) return;
    afterNextRender(
      () => {
        const button = this.host.nativeElement.querySelector<HTMLButtonElement>(`[data-labels="${CSS.escape(id)}"]`);
        if (!button) return;
        button.focus();
        // Only while it keeps the keyboard: a word filtered away later by a search must not move it
        this.focusedWord.set(id);
        button.addEventListener('blur', () => this.focusedWord.update(focused => (focused === id ? null : focused)), { once: true });
      },
      { injector: this.injector },
    );
  }
}
