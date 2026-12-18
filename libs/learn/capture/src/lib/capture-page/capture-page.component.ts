import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { interval, map, of, startWith, switchMap } from 'rxjs';
import { Events, injectDispatch } from '@ngrx/signals/events';
import { capturePageEvents, LabelStore, LanguageStore, LearnLibraryStore, NewSourceStore, sourceRecorderEvents } from '@jost/learn/state';
import { LabelFilterComponent, LabelManagerComponent, type SourceDetails, SourceDetailsFormComponent, SourceListComponent } from '@jost/learn/ui';

/**
 * Turning reels and spoken words into recordings (ADR 0006: everything the
 * user does is an event): record the microphone or the sound of a browser
 * tab, or choose a file; name it,
 * upload it; then the list of recordings to label, edit or delete, and the
 * labels themselves (ADR 0009).
 */
@Component({
  selector: 'jost-capture-page',
  imports: [LabelFilterComponent, LabelManagerComponent, SourceDetailsFormComponent, SourceListComponent],
  templateUrl: './capture-page.component.html',
  styleUrl: './capture-page.component.scss',
})
export class CapturePageComponent {
  protected readonly library = inject(LearnLibraryStore);
  protected readonly newSource = inject(NewSourceStore);
  protected readonly labels = inject(LabelStore);
  /** The recordings are those of the chosen language (ADR 0013), and so are the labels to filter them by. */
  protected readonly language = inject(LanguageStore);
  protected readonly dispatch = injectDispatch(capturePageEvents);

  /** What the form starts with: the file name without its extension. */
  protected readonly draftDetails = computed<SourceDetails | null>(() => {
    const draft = this.newSource.draft();
    return draft ? { title: draft.fileName.replace(/\.[^.]+$/, '').slice(0, 120), reelUrl: null, creator: null } : null;
  });

  /** The recording's length on screen, ticking only while it records. */
  protected readonly recordedFor = toSignal(
    toObservable(this.newSource.startedAt).pipe(
      switchMap(startedAt =>
        startedAt
          ? interval(1000).pipe(
              startWith(0),
              map(() => Math.max(0, Math.floor((Date.now() - startedAt.getTime()) / 1000))),
            )
          : of(0),
      ),
      map(seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`),
    ),
    { initialValue: '0:00' },
  );

  /** An upload that failed is told where it was started; other failures by the list. */
  protected readonly uploadError = computed(() => (this.library.upload().status === 'failed' ? this.library.error() : null));
  protected readonly listError = computed(() => (this.library.upload().status === 'failed' ? null : this.library.error()));

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly recordingsHeading = viewChild.required<ElementRef<HTMLElement>>('recordingsHeading');

  constructor() {
    this.dispatch.opened();
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());

    // What the user acted on goes away when the state moves on: the keyboard
    // follows to what takes its place, instead of falling back to the page top
    let hadDraft = false;
    effect(() => {
      const recorder = this.newSource.recorder();
      const hasDraft = this.newSource.draft() !== null;
      untracked(() => {
        if (recorder === 'recording') this.focus('[data-focus="stop"]');
        else if (hadDraft && !hasDraft) this.focus('[data-focus="microphone"]');
        hadDraft = hasDraft;
      });
    });
    // A recording refused while the browser asked returns to its own button,
    // which the question had taken off the page. The event says which way
    // failed; the state alone would not tell a refusal from a finished one
    inject(Events)
      .on(sourceRecorderEvents.failed)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        const way = this.newSource.way();
        if (way) this.focus(`[data-focus="${way}"]`);
      });
  }

  protected chooseFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    // Emptied, so choosing the same file again is noticed too
    input.value = '';
    if (file) this.dispatch.fileChosen({ file });
  }

  protected delete(change: { id: string }): void {
    this.dispatch.sourceDeleted(change);
    // The item and its Delete button go; the list's heading takes the keyboard
    this.focus(this.recordingsHeading().nativeElement);
  }

  private focus(target: string | HTMLElement): void {
    afterNextRender(() => (typeof target === 'string' ? this.host.nativeElement.querySelector<HTMLElement>(target) : target)?.focus(), {
      injector: this.injector,
    });
  }

  protected upload(details: SourceDetails): void {
    const draft = this.newSource.draft();
    if (draft) this.dispatch.recordingSubmitted({ file: draft.file, fileName: draft.fileName, ...details });
  }
}
