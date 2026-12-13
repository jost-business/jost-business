import { Component, inject } from '@angular/core';
import { injectDispatch } from '@ngrx/signals/events';
import { capturePageEvents, LearnLibraryStore } from '@jost/learn/state';

/** Stand-in until the capture feature arrives (slice 1, step 4): lists the recordings. */
@Component({
  selector: 'app-capture-page',
  template: `
    <h1>Capture</h1>
    @switch (store.status()) {
      @case ('ready') {
        <p role="status">{{ store.sources().length }} recordings, {{ store.cards().length }} cards.</p>
      }
      @case ('failed') {
        <p role="alert">{{ store.error() }}</p>
      }
      @default {
        <p role="status" aria-busy="true">Loading…</p>
      }
    }
  `,
})
export class CapturePage {
  protected readonly store = inject(LearnLibraryStore);

  constructor() {
    injectDispatch(capturePageEvents).opened();
  }
}
