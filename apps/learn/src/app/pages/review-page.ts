import { Component, inject } from '@angular/core';
import { injectDispatch } from '@ngrx/signals/events';
import { ReviewStore, reviewPageEvents } from '@jost/learn/state';

/** Stand-in until the review feature arrives (slice 1, step 5): shows what is due. */
@Component({
  selector: 'app-review-page',
  template: `
    <h1>Learn</h1>
    @switch (store.status()) {
      @case ('ready') {
        <p role="status">{{ store.queue().length }} cards due, {{ store.newLeftToday() }} new ones left today.</p>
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
export class ReviewPage {
  protected readonly store = inject(ReviewStore);

  constructor() {
    injectDispatch(reviewPageEvents).opened();
  }
}
