import { afterNextRender, Component, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { type SourceDetails, SourceDetailsFormComponent } from '../source-details-form/source-details-form.component';

/** A recording as the list shows it; the learn state's LearnSource fits. */
export interface SourceListItem extends SourceDetails {
  id: string;
  createdAt: Date;
  durationMs: number;
  cardCount: number;
  /** Set once its sound is deleted: its cards can be looked at, no more words marked. */
  doneAt: Date | null;
}

/** The user's recordings, newest first, each to mark words in (a route relative to the page), edit or delete. */
@Component({
  selector: 'jost-source-list',
  imports: [DatePipe, RouterLink, SourceDetailsFormComponent],
  templateUrl: './source-list.component.html',
  styleUrl: './source-list.component.scss',
})
export class SourceListComponent {
  readonly sources = input.required<SourceListItem[]>();
  /** While a change is on its way: edit and delete wait. */
  readonly busy = input(false);
  /** Why the last change failed; an edit then stays open with what was typed. */
  readonly error = input<string | null>(null);

  readonly edited = output<{ id: string; changes: SourceDetails }>();
  readonly deleted = output<{ id: string }>();

  /** The recording whose details are open for editing. */
  protected readonly editing = signal<string | null>(null);
  /** The recording the delete dialog asks about. */
  protected readonly deleting = signal<SourceListItem | null>(null);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('deleteDialog');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** The edit sent and not answered yet, and whether the parent took it up. */
  private readonly saving = signal<{ id: string; started: boolean } | null>(null);

  constructor() {
    // The edit closes once the parent was busy with it and is done, unless it failed
    effect(() => {
      const busy = this.busy();
      untracked(() => {
        const saving = this.saving();
        if (!saving) return;
        if (busy) {
          this.saving.set({ ...saving, started: true });
        } else if (saving.started) {
          this.saving.set(null);
          if (!this.error()) this.close(saving.id);
        }
      });
    });
  }

  protected open(id: string): void {
    this.editing.set(id);
  }

  protected save(id: string, changes: SourceDetails): void {
    this.saving.set({ id, started: false });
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

  protected duration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}
