import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, input, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import type { LearnLanguage } from '@jost/models';
import { LabelStore, type LearnCard, LearnLibraryStore, MarkingStore, markingPageEvents } from '@jost/learn/state';
import { CardFormComponent, CardListComponent, type CardText, RecordingNamePipe, WaveformComponent } from '@jost/learn/ui';

const NO_TEXT: CardText = { front: '', back: '', usage: null, example: null, labelIds: [] };

/**
 * Marking words in one recording and making cards of them (ADR 0006: what the
 * user does is an event). The range is marked on the waveform and heard
 * exactly; "Save & next" cuts the card's clip on the server and moves on to
 * where the next word usually is. A card of this recording can be chosen to
 * change its text or range.
 */
@Component({
  selector: 'jost-marking-page',
  imports: [DatePipe, RecordingNamePipe, RouterLink, WaveformComponent, CardFormComponent, CardListComponent],
  templateUrl: './marking-page.component.html',
  styleUrl: './marking-page.component.scss',
})
export class MarkingPageComponent {
  /** From the route, capture/:language/:sourceId: the recording and its set (ADR 0013). */
  readonly language = input.required<LearnLanguage>();
  readonly sourceId = input.required<string>();

  protected readonly library = inject(LearnLibraryStore);
  protected readonly marking = inject(MarkingStore);
  protected readonly labels = inject(LabelStore);
  protected readonly dispatch = injectDispatch(markingPageEvents);

  protected readonly source = computed(() => this.library.sources().find(source => source.id === this.sourceId()) ?? null);
  protected readonly cards = computed(() => this.library.cardsBySource().get(this.sourceId()) ?? []);
  protected readonly editingCard = computed(() => this.cards().find(card => card.id === this.marking.editingCardId()) ?? null);

  /**
   * What the card form starts from: the chosen card, or after each save an
   * empty one with the labels of the card made last, as the words of a reel
   * often share a topic. A new object each time, so the form starts again;
   * other cards changing meanwhile do not wipe what is being typed.
   */
  protected readonly cardText = computed<CardText>(() => {
    this.marking.saved();
    const id = this.marking.editingCardId();
    return untracked(() => {
      const card = this.cards().find(existing => existing.id === id);
      if (card) return { front: card.front, back: card.back, usage: card.usage, example: card.example, labelIds: card.labelIds };
      const newest = this.cards().reduce<LearnCard | null>((last, next) => (!last || next.createdAt > last.createdAt ? next : last), null);
      return { ...NO_TEXT, labelIds: newest?.labelIds ?? [] };
    });
  });

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    effect(() => {
      const opened = { sourceId: this.sourceId(), language: this.language() };
      untracked(() => this.dispatch.opened(opened));
    });
    // Leaving the page ends what it plays
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());

    // The keyboard follows the work: after a save and when a card is chosen
    // into the form, without sound back to the card that was saved, and to the
    // note once the recording is done
    let seen = { saved: this.marking.saved(), editing: this.marking.editingCardId(), status: this.marking.status() };
    effect(() => {
      const now = { saved: this.marking.saved(), editing: this.marking.editingCardId(), status: this.marking.status() };
      untracked(() => {
        if (now.status === 'done' && seen.status === 'ready') this.focus('#done-note');
        else if (now.saved !== seen.saved && now.status === 'done' && seen.editing) this.focus(`[data-edit="${CSS.escape(seen.editing)}"]`);
        else if (now.saved !== seen.saved || (now.editing && now.editing !== seen.editing)) this.focus('#card-front');
        seen = now;
      });
    });
  }

  protected togglePreview(): void {
    if (this.marking.playing()) this.dispatch.previewStopped();
    else this.dispatch.previewStarted();
  }

  protected choose(card: { id: string; startMs: number; endMs: number }): void {
    this.dispatch.cardChosen({ id: card.id, range: { startMs: card.startMs, endMs: card.endMs } });
  }

  protected cancelEdit(): void {
    const id = this.marking.editingCardId();
    this.dispatch.cardEditCancelled();
    if (id) this.focus(`[data-edit="${CSS.escape(id)}"]`);
  }

  protected save(text: CardText): void {
    const range = this.marking.range();
    const card = this.editingCard();
    if (card) {
      // The clip is cut again only when the range moved
      const moved = card.startMs !== range.startMs || card.endMs !== range.endMs;
      this.dispatch.cardEdited({ id: card.id, changes: { ...text, ...(moved ? { startMs: range.startMs, endMs: range.endMs } : {}) } });
    } else {
      this.dispatch.cardSubmitted({ sourceId: this.sourceId(), startMs: range.startMs, endMs: range.endMs, ...text });
    }
  }

  /** The sound goes (ADR 0008); once it has, the keyboard goes to the note that says so. */
  protected markDone(dialog: HTMLDialogElement): void {
    this.dispatch.sourceMarkedDone({ id: this.sourceId() });
    dialog.close();
  }

  protected delete(change: { id: string }): void {
    this.dispatch.cardDeleted(change);
    this.focus('#cards');
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }
}
