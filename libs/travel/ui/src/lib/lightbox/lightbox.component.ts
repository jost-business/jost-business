import { afterNextRender, Component, computed, DestroyRef, DOCUMENT, effect, ElementRef, inject, input, model, output, signal, viewChild } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import type { Photo } from '@jost/models';

/** How far a finger has to move before it counts as a swipe, in px. */
const SWIPE = 50;

/**
 * One photo over the whole window, paging through a list of photos. A modal
 * dialog: the browser keeps the focus in it and puts it above everything,
 * sticky headings included.
 *
 * - Arrow keys or the arrows page, round the ends; a counter shows where.
 * - On a phone a swipe left or right pages, a swipe down closes.
 * - Escape, the close button or a tap anywhere but the arrows closes. On a
 *   phone the photo fills the screen, so there is no backdrop left to tap.
 *
 * The page shows it with an index and removes it on `closed`.
 */
@Component({
  selector: 'jost-lightbox',
  imports: [NgOptimizedImage],
  templateUrl: './lightbox.component.html',
  styleUrl: './lightbox.component.scss',
})
export class LightboxComponent {
  readonly photos = input.required<Photo[]>();
  /** The photo shown; changes when the user pages. */
  readonly index = model.required<number>();
  /** For the alt text of the photos. */
  readonly alt = input('');
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** The shown photo; a photo deleted meanwhile moves it to the last one. */
  protected readonly photo = computed(() => {
    const photos = this.photos();
    return photos[Math.min(this.index(), photos.length - 1)];
  });

  /** How far the photo follows the finger while swiping. */
  protected readonly offset = signal({ x: 0, y: 0 });
  protected readonly swiping = signal(false);
  private start: { x: number; y: number; pointer: number } | null = null;
  /** A swipe ends in a click too; that click must not close the lightbox. */
  private swiped = false;

  constructor() {
    const root = inject(DOCUMENT).documentElement;
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      // The page behind would scroll on the wheel or a drag over the backdrop
      root.style.overflow = 'hidden';
    });
    inject(DestroyRef).onDestroy(() => root.style.removeProperty('overflow'));

    // The neighbours load in the background, so paging shows them at once
    effect(() => {
      const photos = this.photos();
      const i = this.index();
      for (const step of [1, -1]) {
        const neighbour = photos[(i + step + photos.length) % photos.length];
        if (neighbour && photos.length > 1) new Image().src = neighbour.url;
      }
    });
  }

  protected next(): void {
    this.index.update(i => (i + 1) % this.photos().length);
  }

  protected prev(): void {
    this.index.update(i => (i - 1 + this.photos().length) % this.photos().length);
  }

  protected close(): void {
    this.closed.emit();
  }

  /** Escape: the page removes the dialog, rather than the browser only hiding it. */
  protected cancelled(event: Event): void {
    event.preventDefault();
    this.close();
  }

  protected clicked(): void {
    if (this.swiped) this.swiped = false;
    else this.close();
  }

  protected pointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    this.start = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
    this.swiped = false;
    this.swiping.set(true);
  }

  protected pointerMove(event: PointerEvent): void {
    if (event.pointerId !== this.start?.pointer) return;
    const x = event.clientX - this.start.x;
    const y = event.clientY - this.start.y;
    if (Math.hypot(x, y) > 10) this.swiped = true;
    // Sideways it follows the finger; down only, as down is the way out
    this.offset.set(Math.abs(x) > Math.abs(y) ? { x, y: 0 } : { x: 0, y: Math.max(0, y) });
  }

  protected pointerUp(event: PointerEvent): void {
    if (event.pointerId !== this.start?.pointer) return;
    const { x, y } = this.offset();
    this.reset();
    if (x <= -SWIPE) this.next();
    else if (x >= SWIPE) this.prev();
    else if (y >= SWIPE * 2) this.close();
  }

  protected reset(): void {
    this.start = null;
    this.swiping.set(false);
    this.offset.set({ x: 0, y: 0 });
  }
}
