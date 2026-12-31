import { afterNextRender, Component, type ElementRef, input, output, viewChild } from '@angular/core';
import type { FoodDto } from '@jost/models';
import { AmountPipe } from '../amount';

/**
 * The dialog that picks a food: the ones the photo may show, then a search
 * of the table. It opens when it is rendered; `closed` asks to take it away.
 */
@Component({
  selector: 'jost-food-picker',
  imports: [AmountPipe],
  templateUrl: './food-picker.component.html',
  styleUrl: './food-picker.component.scss',
})
export class FoodPickerComponent {
  readonly heading = input.required<string>();
  readonly alternatives = input<readonly FoodDto[]>([]);
  readonly text = input('');
  /** Null until there is an answer. */
  readonly foods = input<readonly FoodDto[] | null>(null);
  readonly error = input<string | null>(null);

  readonly typed = output<string>();
  readonly chosen = output<FoodDto>();
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  constructor() {
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      // Not the first food, which the browser would take: that looks chosen already
      this.title().nativeElement.focus();
    });
  }
}
