import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { LearnLabelDto, LearnLanguage } from '@jost/models';
import { LabelChipComponent } from '../label-chip/label-chip.component';
import { type LabelChoice, LabelPickerComponent } from '../label-picker/label-picker.component';
import { type SourceDetails, SourceDetailsFormComponent } from '../source-details-form/source-details-form.component';

/** A recording as the list shows it; the learn state's LearnSource fits. */
export interface SourceListItem extends SourceDetails {
  id: string;
  /** The set it records for: its marking page is under it. */
  language: LearnLanguage;
  createdAt: Date;
  durationMs: number;
  cardCount: number;
  /** Set once its sound is deleted: its cards can be looked at, no more words marked. */
  doneAt: Date | null;
  /** The labels any of its cards has (ADR 0010). */
  labelIds: number[];
  /** The labels all of its cards have. */
  sharedLabelIds: number[];
}

/** Labels to give to every card of a recording, and labels to take from each. */
export interface CardLabelsChange {
  id: string;
  add: number[];
  remove: number[];
}

/** The user's recordings, newest first, each to mark words in (a route relative to the page), label, edit or delete. */
@Component({
  selector: 'jost-source-list',
  imports: [DatePipe, LabelChipComponent, LabelPickerComponent, RouterLink, SourceDetailsFormComponent],
  templateUrl: './source-list.component.html',
  styleUrl: './source-list.component.scss',
  // Takes the keyboard when the recording it was on left the list
  host: { tabindex: '-1' },
})
export class SourceListComponent {
  readonly sources = input.required<SourceListItem[]>();
  /** All labels, to show a recording's and choose from. */
  readonly labels = input<LearnLabelDto[]>([]);
  /** While a change is on its way: edit and delete wait. */
  readonly busy = input(false);
  /** Why the last change failed; an edit then stays open with what was typed. */
  readonly error = input<string | null>(null);
  /** What to say when there are no recordings to show. */
  readonly emptyText = input('No recordings yet. Record a tab or choose a file above.');

  readonly edited = output<{ id: string; changes: SourceDetails }>();
  readonly deleted = output<{ id: string }>();
  /** Labels changed on all cards of a recording at once; only those the user changed. */
  readonly cardLabelsChanged = output<CardLabelsChange>();

  /** The recording whose details are open for editing. */
  protected readonly editing = signal<string | null>(null);
  /** The recording the delete dialog asks about. */
  protected readonly deleting = signal<SourceListItem | null>(null);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('deleteDialog');
  /** The recording the label dialog is open for, and its labels as ticked so far. */
  protected readonly labelling = signal<({ source: SourceListItem } & LabelChoice) | null>(null);
  private readonly labelDialog = viewChild.required<ElementRef<HTMLDialogElement>>('labelDialog');
  /** A recording's labels in the order of the label list; ids of deleted labels drop out. */
  protected readonly labelsOf = computed(() => {
    const labels = this.labels();
    return (source: SourceListItem) => labels.filter(label => source.labelIds.includes(label.id));
  });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** The change sent and not answered yet, and whether the parent took it up. */
  private readonly saving = signal<{ id: string; change: 'details' | 'labels'; started: boolean } | null>(null);

  constructor() {
    // The edit closes once the parent was busy with it and is done, unless it
    // failed; after new labels the keyboard goes back to the recording's
    // Labels button, or to the list if a filter took the recording away
    effect(() => {
      const busy = this.busy();
      untracked(() => {
        const saving = this.saving();
        if (!saving) return;
        if (busy) {
          this.saving.set({ ...saving, started: true });
        } else if (saving.started) {
          this.saving.set(null);
          if (saving.change === 'labels') this.focusLabels(saving.id);
          else if (!this.error()) this.close(saving.id);
        }
      });
    });
  }

  protected open(id: string): void {
    this.editing.set(id);
  }

  protected save(id: string, changes: SourceDetails): void {
    this.saving.set({ id, change: 'details', started: false });
    this.edited.emit({ id, changes });
  }

  /** Back to the item, with the keyboard on its Edit button where it left. */
  protected close(id: string): void {
    this.editing.set(null);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLButtonElement>(`[data-edit="${CSS.escape(id)}"]`)?.focus(), {
      injector: this.injector,
    });
  }

  protected askToDelete(source: SourceListItem): void {
    this.deleting.set(source);
    this.dialog().nativeElement.showModal();
  }

  protected confirmDelete(): void {
    const source = this.deleting();
    if (source) this.deleted.emit({ id: source.id });
    this.dialog().nativeElement.close();
  }

  protected chooseLabels(source: SourceListItem): void {
    this.labelling.set({ source, selected: source.sharedLabelIds, partly: partlyOf(source) });
    // Once its content is there: the keyboard lands on the first label, and the title names the dialog
    afterNextRender(() => this.labelDialog().nativeElement.showModal(), { injector: this.injector });
  }

  protected pick(choice: LabelChoice): void {
    this.labelling.update(labelling => labelling && { ...labelling, ...choice });
  }

  /**
   * Sends only what the user changed: a label ticked now that not all cards
   * had goes to all, one no longer ticked nor half ticked comes off all. A
   * half ticked label left alone stays on the cards that have it.
   */
  protected saveLabels(event: SubmitEvent): void {
    event.preventDefault();
    const labelling = this.labelling();
    this.labelDialog().nativeElement.close();
    if (!labelling) return;
    const { source, selected, partly } = labelling;
    const add = selected.filter(id => !source.sharedLabelIds.includes(id));
    const remove = source.labelIds.filter(id => !selected.includes(id) && !partly.includes(id));
    if (add.length === 0 && remove.length === 0) {
      this.focusLabels(source.id);
      return;
    }
    this.saving.set({ id: source.id, change: 'labels', started: false });
    this.cardLabelsChanged.emit({ id: source.id, add, remove });
  }

  private focusLabels(id: string): void {
    afterNextRender(
      () => {
        const button = this.host.nativeElement.querySelector<HTMLButtonElement>(`[data-labels="${CSS.escape(id)}"]`);
        (button ?? this.host.nativeElement).focus();
      },
      { injector: this.injector },
    );
  }

  protected duration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}

/** The labels only some of the recording's cards have. */
function partlyOf(source: SourceListItem): number[] {
  return source.labelIds.filter(id => !source.sharedLabelIds.includes(id));
}
