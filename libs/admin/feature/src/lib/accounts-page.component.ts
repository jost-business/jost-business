import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AdminAccountDto } from '@jost/models';
import { AccountsStore, messageOf } from '@jost/admin/state';
import { AccountListComponent } from '@jost/admin/ui';
import { AuthStore } from '@jost/shared';
import type { Observable } from 'rxjs';

/** Every account of the site, to change, deactivate or look at its progress. */
@Component({
  selector: 'jost-accounts-page',
  imports: [AccountListComponent, RouterLink],
  template: `
    <div class="heading">
      <h1>Accounts</h1>
      <a routerLink="/accounts/new" class="button-link">New account</a>
    </div>
    @if (store.accountsError(); as error) {
      <p role="alert">The accounts could not be loaded: {{ error }}</p>
    }
    @if (error(); as error) {
      <p role="alert">{{ error }}</p>
    }
    @if (store.accountsLoading() && store.accounts().length === 0) {
      <p class="soft">Loading…</p>
    } @else {
      <jost-account-list [accounts]="store.accounts()" [me]="me()" [busy]="busy()" (deactivated)="deactivate($event)" (reactivated)="reactivate($event)" />
    }
  `,
  styleUrl: './accounts-page.component.scss',
})
export class AccountsPageComponent {
  protected readonly store = inject(AccountsStore);
  private readonly auth = inject(AuthStore);
  protected readonly me = computed(() => this.auth.user()?.id);
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.store.showAccounts();
  }

  protected deactivate(account: AdminAccountDto): void {
    this.run(account.id, this.store.deactivate(account.id));
  }

  protected reactivate(account: AdminAccountDto): void {
    this.run(account.id, this.store.reactivate(account.id));
  }

  private run(id: string, change: Observable<unknown>): void {
    this.busy.set(id);
    this.error.set(null);
    change.subscribe({
      error: (error: unknown) => {
        this.error.set(messageOf(error));
        this.busy.set(null);
      },
      complete: () => this.busy.set(null),
    });
  }
}
