import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { LEARN_LANGUAGES, type LearnLanguage } from '@jost/models';

/** A card as the list shows it; the learn state's LearnCard fits. */
export interface CardListItem {
  id: string;
  /** The set it belongs to (ADR 0013): its words are marked up in that language. */
  language: LearnLanguage;
  front: string;
  back: string;
  startMs: number;
  endMs: number;
  clipUrl: string;
}

/**
 * The cards made from one recording, in the order they appear in it: each
 * to hear, to change (its text and range, in the parent's form) or to delete.
 */
@Component({
  selector: 'jost-card-list',
  templateUrl: './card-list.component.html',
  styleUrl: './card-list.component.scss',
})
export class CardListComponent {
  readonly cards = input.required<readonly CardListItem[]>();
  protected readonly languages = LEARN_LANGUAGES;
  /** The card being changed right now; it is marked and cannot be chosen again. */
  readonly editingId = input<string | null>(null);
  /** While a change is on its way: edit and delete wait. */
  readonly busy = input(false);

  readonly played = output<{ url: string }>();
  readonly chosen = output<CardListItem>();
  readonly deleted = output<{ id: string }>();

  /** The card the delete dialog asks about. */
  protected readonly deleting = signal<CardListItem | null>(null);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('deleteDialog');

  protected askToDelete(card: CardListItem): void {
    this.deleting.set(card);
    this.dialog().nativeElement.showModal();
  }

  protected confirmDelete(): void {
    const card = this.deleting();
    if (card) this.deleted.emit({ id: card.id });
    this.dialog().nativeElement.close();
  }

  protected range(card: CardListItem): string {
    return `${(card.startMs / 1000).toFixed(2)}–${(card.endMs / 1000).toFixed(2)} s`;
  }
}
