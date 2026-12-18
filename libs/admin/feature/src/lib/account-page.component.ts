import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AdminAccountChanges } from '@jost/models';
import { AccountsStore, messageOf } from '@jost/admin/state';
import { AccountFormComponent, AccountHeadingComponent, PasswordFormComponent } from '@jost/admin/ui';

/** One account: its name, role and sets, and a new password. */
@Component({
  selector: 'jost-account-page',
  imports: [AccountFormComponent, AccountHeadingComponent, PasswordFormComponent, RouterLink],
  template: `
    @if (account(); as account) {
      <header>
        <a class="back" routerLink="/">Accounts</a>
        <jost-account-heading [account]="account" />
      </header>

      <section aria-labelledby="account-title">
        <h2 id="account-title">Role and sets</h2>
        <jost-account-form [account]="account" [busy]="saving()" [error]="error()" (changed)="save($event)" />
        @if (saved()) {
          <p class="saved" role="status">Saved.</p>
        }
      </section>

      <section aria-labelledby="password-title">
        <h2 id="password-title">Password</h2>
        <jost-password-form [busy]="settingPassword()" [error]="passwordError()" [saved]="passwordsSet()" (submitted)="setPassword($event)" />
        @if (passwordsSet() > 0) {
          <p class="saved" role="status">The new password is set. Tell it to {{ account.name }}.</p>
        }
      </section>
    } @else if (store.accountError(); as error) {
      <header>
        <a class="back" routerLink="/">Accounts</a>
        <h1>Account</h1>
      </header>
      <p role="alert">The account could not be loaded: {{ error }}</p>
    } @else {
      <a class="back" routerLink="/">Accounts</a>
      <p class="soft">Loading…</p>
    }
  `,
  styleUrl: './accounts-page.component.scss',
})
export class AccountPageComponent {
  /** From the route (:id). */
  readonly id = input.required<string>();

  protected readonly store = inject(AccountsStore);
  protected readonly account = this.store.account;

  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly settingPassword = signal(false);
  protected readonly passwordError = signal<string | null>(null);
  protected readonly passwordsSet = signal(0);

  constructor() {
    effect(() => this.store.showAccount(this.id()));
  }

  protected save(changes: AdminAccountChanges): void {
    this.saving.set(true);
    this.saved.set(false);
    this.error.set(null);
    this.store.change(this.id(), changes).subscribe({
      next: () => this.saved.set(true),
      error: (error: unknown) => {
        this.error.set(messageOf(error));
        this.saving.set(false);
      },
      complete: () => this.saving.set(false),
    });
  }

  protected setPassword(password: string): void {
    this.settingPassword.set(true);
    this.passwordError.set(null);
    this.store.setPassword(this.id(), password).subscribe({
      next: () => this.passwordsSet.update(count => count + 1),
      error: (error: unknown) => {
        this.passwordError.set(messageOf(error));
        this.settingPassword.set(false);
      },
      complete: () => this.settingPassword.set(false),
    });
  }
}
