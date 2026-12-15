import { afterRenderEffect, Component, ElementRef, input, output, viewChild } from '@angular/core';

/** What a card shows; the learn state's LearnQueueCard fits. */
export interface CardFaceItem {
  front: string;
  back: string;
  usage: string | null;
  example: string | null;
}

/**
 * One card while learning: the Darija word with its clip to hear, and once
 * revealed the English meaning, how it is used and an example.
 */
@Component({
  selector: 'jost-card-face',
  templateUrl: './card-face.component.html',
  styleUrl: './card-face.component.scss',
})
export class CardFaceComponent {
  readonly card = input.required<CardFaceItem>();
  readonly revealed = input(false);
  /** The page's key for playing again, named on the button for assistive tech. */
  readonly playKeys = input<string | null>(null);

  readonly played = output<void>();

  private readonly answer = viewChild<ElementRef<HTMLElement>>('answer');

  constructor() {
    // The button that revealed the answer is gone: the keyboard (and a screen
    // reader) moves on to what it revealed
    afterRenderEffect(() => {
      this.answer()?.nativeElement.focus();
    });
  }
}
