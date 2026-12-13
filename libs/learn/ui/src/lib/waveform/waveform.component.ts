import { afterRenderEffect, Component, DestroyRef, ElementRef, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { LEARN_CLIP_MAX_MS, LEARN_CLIP_MIN_MS } from '@jost/models';

/** A part of a recording in milliseconds; the learn state's LearnRange fits. */
export interface WaveformRange {
  startMs: number;
  endMs: number;
}

export type WaveformHandle = 'start' | 'end';

/** Steps for the keyboard: fine, with Shift, with Page Up/Down. */
const STEP_MS = 10;
const SHIFT_STEP_MS = 100;
const PAGE_STEP_MS = 1000;

/**
 * A recording's waveform with the range to cut marked by two handles. The
 * handles are sliders (WAI-ARIA slider pattern): dragged with a pointer,
 * moved with the arrow keys, read out in seconds. Clicking the waveform moves
 * the whole range there. The range always stays one a clip may be: moving one
 * handle too far pushes the other along.
 */
@Component({
  selector: 'jost-waveform',
  templateUrl: './waveform.component.html',
  styleUrl: './waveform.component.scss',
})
export class WaveformComponent {
  /** Loudness per bar, 0 to 1, evenly over the recording. */
  readonly peaks = input.required<readonly number[]>();
  readonly durationMs = input.required<number>();
  readonly range = input.required<WaveformRange>();
  /** Id of a text that explains how to use the handles; screen readers read it with each. */
  readonly describedBy = input<string | null>(null);
  /** While the parent saves the range: it cannot be moved. */
  readonly disabled = input(false);

  readonly rangeChanged = output<WaveformRange>();

  /**
   * The range as shown: follows the input, and moves at once with each key or
   * pointer move. Keys repeat faster than the parent's answer comes back in;
   * counting from the input alone would lose steps.
   */
  protected readonly shown = linkedSignal(() => this.range());

  protected readonly seconds = seconds;
  protected readonly handles: readonly WaveformHandle[] = ['start', 'end'];
  protected readonly dragging = signal<WaveformHandle | null>(null);

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  /** The canvas's size on screen, in CSS pixels; it is drawn again when it changes. */
  private readonly size = signal({ width: 0, height: 0 });

  constructor() {
    const observer = new ResizeObserver(([entry]) => this.size.set({ width: entry.contentRect.width, height: entry.contentRect.height }));
    inject(DestroyRef).onDestroy(() => observer.disconnect());

    // Drawing is a write to the DOM after Angular rendered: afterRenderEffect
    // runs it then, and again only when the peaks or the size change
    afterRenderEffect({
      write: () => {
        const canvas = this.canvas().nativeElement;
        observer.observe(canvas);
        draw(canvas, this.peaks(), this.size());
      },
    });
  }

  protected percent(ms: number): number {
    return this.durationMs() > 0 ? (ms / this.durationMs()) * 100 : 0;
  }

  protected onKeydown(handle: WaveformHandle, event: KeyboardEvent): void {
    if (this.disabled()) return;
    const current = this.shown()[handle === 'start' ? 'startMs' : 'endMs'];
    const step = event.shiftKey ? SHIFT_STEP_MS : STEP_MS;
    const target = (
      {
        ArrowLeft: current - step,
        ArrowDown: current - step,
        ArrowRight: current + step,
        ArrowUp: current + step,
        PageDown: current - PAGE_STEP_MS,
        PageUp: current + PAGE_STEP_MS,
        Home: 0,
        End: this.durationMs(),
      } as Record<string, number>
    )[event.key];
    if (target === undefined) return;
    event.preventDefault();
    this.emit(moveHandle(this.shown(), handle, target, this.durationMs()));
  }

  protected startDrag(handle: WaveformHandle, event: PointerEvent): void {
    event.stopPropagation();
    if (this.disabled()) return;
    // The handle gets every move until the button is let go, even off the track
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.dragging.set(handle);
  }

  protected drag(handle: WaveformHandle, event: PointerEvent): void {
    if (this.dragging() !== handle) return;
    this.emit(moveHandle(this.shown(), handle, this.msAt(event.clientX), this.durationMs()));
  }

  protected endDrag(): void {
    this.dragging.set(null);
  }

  /** A click on the waveform moves the range there, as long as it was. */
  protected jumpTo(event: PointerEvent): void {
    if (this.disabled()) return;
    const { startMs, endMs } = this.shown();
    const length = endMs - startMs;
    const start = Math.min(Math.max(0, this.msAt(event.clientX) - length / 2), this.durationMs() - length);
    this.emit({ startMs: Math.round(start), endMs: Math.round(start + length) });
  }

  private msAt(clientX: number): number {
    const box = this.track().nativeElement.getBoundingClientRect();
    return box.width > 0 ? ((clientX - box.left) / box.width) * this.durationMs() : 0;
  }

  private emit(next: WaveformRange): void {
    const current = this.shown();
    if (next.startMs === current.startMs && next.endMs === current.endMs) return;
    this.shown.set(next);
    this.rangeChanged.emit(next);
  }
}

/**
 * Moves one handle to ms. The range stays inside the recording and between
 * the shortest and longest clip; the other handle follows where it must.
 */
export function moveHandle(range: WaveformRange, handle: WaveformHandle, ms: number, durationMs: number): WaveformRange {
  const min = Math.min(LEARN_CLIP_MIN_MS, durationMs);
  const clamp = (value: number, low: number, high: number) => Math.round(Math.min(Math.max(value, low), high));
  if (handle === 'start') {
    const startMs = clamp(ms, 0, durationMs - min);
    const endMs = clamp(range.endMs, startMs + min, Math.min(durationMs, startMs + LEARN_CLIP_MAX_MS));
    return { startMs, endMs };
  }
  const endMs = clamp(ms, min, durationMs);
  const startMs = clamp(range.startMs, Math.max(0, endMs - LEARN_CLIP_MAX_MS), endMs - min);
  return { startMs, endMs };
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2)} s`;
}

/** Bars mirrored around the middle line, sharp on high-density screens. */
function draw(canvas: HTMLCanvasElement, peaks: readonly number[], size: { width: number; height: number }): void {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(size.width * ratio);
  canvas.height = Math.round(size.height * ratio);
  const context = canvas.getContext('2d');
  if (!context || peaks.length === 0 || size.width === 0) return;

  context.scale(ratio, ratio);
  // The colour comes from the stylesheet, so the theme decides it
  context.fillStyle = getComputedStyle(canvas).color;
  const middle = size.height / 2;
  const bars = Math.min(peaks.length, Math.floor(size.width / 2));
  const barWidth = size.width / bars;
  for (let bar = 0; bar < bars; bar++) {
    // Each bar shows the loudest of the peaks it covers
    let peak = 0;
    const from = Math.floor((bar * peaks.length) / bars);
    const to = Math.floor(((bar + 1) * peaks.length) / bars);
    for (let index = from; index < Math.max(to, from + 1); index++) peak = Math.max(peak, peaks[index]);
    const height = Math.max(1, peak * (size.height - 4));
    context.fillRect(bar * barWidth, middle - height / 2, Math.max(1, barWidth - 1), height);
  }
}
