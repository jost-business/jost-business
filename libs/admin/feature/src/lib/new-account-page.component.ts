import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { AdminAccountCreate } from '@jost/models';
import { AccountsStore, messageOf } from '@jost/admin/state';
import { AccountFormComponent } from '@jost/admin/ui';

/** A new account, with its first password and the sets it learns. */
@Component({
  selector: 'jost-new-account-page',
  imports: [AccountFormComponent, RouterLink],
  template: `
    <header>
      <a class="back" routerLink="/">Accounts</a>
      <h1>New account</h1>
    </header>
    <section aria-labelledby="new-account-title">
      <h2 id="new-account-title">Login, role and sets</h2>
      <jost-account-form [busy]="busy()" [error]="error()" (created)="create($event)" />
    </section>
  `,
  styleUrl: './accounts-page.component.scss',
})
export class NewAccountPageComponent {
  private readonly store = inject(AccountsStore);
  private readonly router = inject(Router);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected create(account: AdminAccountCreate): void {
    this.busy.set(true);
    this.error.set(null);
    this.store.create(account).subscribe({
      next: created => void this.router.navigate(['/accounts', created.id]),
      error: (error: unknown) => {
        this.error.set(messageOf(error));
        this.busy.set(false);
      },
    });
  }
}
