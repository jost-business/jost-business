import { afterNextRender, Component, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import type { LearnLabelDto, LearnLabelInput } from '@jost/models';
import { LabelChipComponent } from '../label-chip/label-chip.component';
import { LabelFormComponent } from '../label-form/label-form.component';

const blank = (): LearnLabelInput => ({ name: '', color: 'mint' });

/** Makes, renames, recolours and deletes labels. */
@Component({
  selector: 'jost-label-manager',
  imports: [LabelChipComponent, LabelFormComponent],
  templateUrl: './label-manager.component.html',
  styleUrl: './label-manager.component.scss',
})
export class LabelManagerComponent {
  readonly labels = input.required<LearnLabelDto[]>();
  /** While a change is on its way. */
  readonly busy = input(false);
  /** Why the last change failed; the form then keeps what was typed. */
  readonly error = input<string | null>(null);

  readonly created = output<LearnLabelInput>();
  readonly edited = output<{ id: number; changes: LearnLabelInput }>();
  readonly deleted = output<{ id: number }>();

  protected readonly editing = signal<number | null>(null);
  protected readonly deleting = signal<LearnLabelDto | null>(null);
  /** A new object empties the new-label form. */
  protected readonly newLabel = signal(blank());
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('deleteDialog');
  private readonly newHeading = viewChild.required<ElementRef<HTMLElement>>('newHeading');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** The change sent and not answered yet, and whether the parent took it up. */
  private readonly saving = signal<{ label: number | 'new'; started: boolean } | null>(null);

  constructor() {
    // A form is done once the parent was busy with it and finished, unless it failed
    effect(() => {
      const busy = this.busy();
      untracked(() => {
        const saving = this.saving();
        if (!saving) return;
        if (busy) {
          this.saving.set({ ...saving, started: true });
        } else if (saving.started) {
          this.saving.set(null);
          if (this.error()) return;
          if (saving.label === 'new') this.newLabel.set(blank());
          else this.close(saving.label);
        }
      });
    });
  }

  protected create(label: LearnLabelInput): void {
    this.saving.set({ label: 'new', started: false });
    this.created.emit(label);
  }

  protected save(id: number, changes: LearnLabelInput): void {
    this.saving.set({ label: id, started: false });
    this.edited.emit({ id, changes });
  }

  /** Back to the list, with the keyboard on the label's Edit button. */
  protected close(id: number): void {
    this.editing.set(null);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLButtonElement>(`[data-edit="${id}"]`)?.focus(), { injector: this.injector });
  }

  protected askToDelete(label: LearnLabelDto): void {
    this.deleting.set(label);
    this.dialog().nativeElement.showModal();
  }

  protected confirmDelete(): void {
    const label = this.deleting();
    if (label) this.deleted.emit({ id: label.id });
    this.dialog().nativeElement.close();
    // The label's row goes; the keyboard waits at the new-label form
    afterNextRender(() => this.newHeading().nativeElement.focus(), { injector: this.injector });
  }
}
