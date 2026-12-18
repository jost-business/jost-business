import { Component, computed, input, output } from '@angular/core';
import { LEARN_LANGUAGES, type LearnLabelDto, type LearnWishDto } from '@jost/models';
import { LabelChipComponent } from '../label-chip/label-chip.component';

/**
 * The open wishes of a set (ADR 0014), oldest first, each with the word if
 * it was written ahead, who asked and its labels. Those the user may withdraw have a button for it.
 */
@Component({
  selector: 'jost-wish-list',
  imports: [LabelChipComponent],
  templateUrl: './wish-list.component.html',
  styleUrl: './wish-list.component.scss',
})
export class WishListComponent {
  readonly wishes = input.required<readonly LearnWishDto[]>();
  readonly labels = input<readonly LearnLabelDto[]>([]);

  readonly withdrawn = output<{ id: string }>();

  private readonly labelsById = computed(() => new Map(this.labels().map(label => [label.id, label])));

  protected langOf(wish: LearnWishDto): string {
    return LEARN_LANGUAGES[wish.language].lang;
  }

  protected labelsOf(wish: LearnWishDto): LearnLabelDto[] {
    const byId = this.labelsById();
    return wish.labelIds.flatMap(id => byId.get(id) ?? []);
  }
}
