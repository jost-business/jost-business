import { Component, input, linkedSignal, output } from '@angular/core';
import type { LearnLabelDto } from '@jost/models';
import { LabelChipComponent } from '../label-chip/label-chip.component';

/** The labels ticked, and those still half ticked: left as they are. */
export interface LabelChoice {
  selected: number[];
  partly: number[];
}

/**
 * Ticking labels for a card, or for all cards of a recording. A label only
 * some of them have shows half ticked (the native indeterminate state) and
 * stays so until it is clicked: then it is ticked for all, and once more,
 * for none. Both lists come out ascending, after every click.
 */
@Component({
  selector: 'jost-label-picker',
  imports: [LabelChipComponent],
  templateUrl: './label-picker.component.html',
  styleUrl: './label-picker.component.scss',
})
export class LabelPickerComponent {
  readonly labels = input.required<readonly LearnLabelDto[]>();
  readonly selected = input<number[]>([]);
  readonly partly = input<number[]>([]);
  /** Names the group; shown unless the dialog's title says it already. */
  readonly legend = input('Labels');
  readonly legendHidden = input(false);

  readonly changed = output<LabelChoice>();

  /** Starts again from the inputs whenever the parent gives new ones. */
  protected readonly choice = linkedSignal<LabelChoice>(() => ({ selected: this.selected(), partly: this.partly() }));

  protected tick(id: number, ticked: boolean): void {
    const { selected, partly } = this.choice();
    const others = selected.filter(chosen => chosen !== id);
    const next = { selected: ticked ? [...others, id].sort((a, b) => a - b) : others, partly: partly.filter(half => half !== id) };
    this.choice.set(next);
    this.changed.emit(next);
  }
}
