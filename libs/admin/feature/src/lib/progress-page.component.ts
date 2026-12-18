import { Component, computed, effect, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccountsStore } from '@jost/admin/state';
import { ProgressViewComponent } from '@jost/admin/ui';

/** How one learner is doing in each of their sets. */
@Component({
  selector: 'jost-progress-page',
  imports: [ProgressViewComponent, RouterLink],
  template: `
    <header>
      <a class="back" routerLink="/">Accounts</a>
      <h1>Progress{{ name() ? ' of ' + name() : '' }}</h1>
    </header>
    @if (store.progressError(); as error) {
      <p role="alert">The progress could not be loaded: {{ error }}</p>
    } @else if (store.progress(); as progress) {
      <jost-progress-view [progress]="progress" />
    } @else {
      <p class="soft">Loading…</p>
    }
  `,
  styleUrl: './accounts-page.component.scss',
})
export class ProgressPageComponent {
  /** From the route (:id). */
  readonly id = input.required<string>();

  protected readonly store = inject(AccountsStore);
  protected readonly name = computed(() => this.store.accounts().find(account => account.id === this.id())?.name);

  constructor() {
    effect(() => this.store.showProgress(this.id()));
  }
}
