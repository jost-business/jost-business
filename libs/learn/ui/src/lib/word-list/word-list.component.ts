import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LearnLabelDto } from '@jost/models';
import { LabelChipComponent } from '../label-chip/label-chip.component';

/** A word as the list shows it; the learn state's LearnWord fits. */
export interface WordListItem {
  id: string;
  front: string;
  back: string;
  usage: string | null;
  example: string | null;
  sourceId: string | null;
  sourceTitle: string | null;
  labelIds: number[];
  clipUrl: string;
}

/**
 * Words with their meaning, to hear and to look through. The recording each
 * comes from links to where it is changed or deleted.
 */
@Component({
  selector: 'jost-word-list',
  imports: [RouterLink, LabelChipComponent],
  templateUrl: './word-list.component.html',
  styleUrl: './word-list.component.scss',
})
export class WordListComponent {
  readonly words = input.required<readonly WordListItem[]>();
  /** All labels, to show a word's by name and colour. */
  readonly labels = input<readonly LearnLabelDto[]>([]);

  readonly played = output<{ url: string }>();

  protected readonly labelById = computed(() => new Map(this.labels().map(label => [label.id, label])));
}
