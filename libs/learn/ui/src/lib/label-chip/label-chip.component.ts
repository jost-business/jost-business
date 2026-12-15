import { Component, input } from '@angular/core';
import type { LearnLabelDto } from '@jost/models';

/** A label's name on its colour. */
@Component({
  selector: 'jost-label-chip',
  template: '{{ label().name }}',
  styleUrl: './label-chip.component.scss',
  host: { '[attr.data-color]': 'label().color' },
})
export class LabelChipComponent {
  readonly label = input.required<Pick<LearnLabelDto, 'name' | 'color'>>();
}
