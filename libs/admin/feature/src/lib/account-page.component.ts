import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AdminAccountChanges } from '@jost/models';
import { AccountsStore, messageOf } from '@jost/admin/state';
import { AccountFormComponent, PasswordFormComponent } from '@jost/admin/ui';

/** One account: its name, role and sets, and a new password. */
@Component({
  selector: 'jost-account-page',
  imports: [AccountFormComponent, PasswordFormComponent, RouterLink],
  template: `
    <a routerLink="/">Accounts</a>
    @if (account(); as account) {
      <div class="heading">
        <h1>{{ account.name }}</h1>
        @if (account.sets.length > 0) {
          <a [routerLink]="['/accounts', account.id, 'progress']">Progress</a>
        }
      </div>
      <p class="soft">
        {{ account.email }}
        @if (account.disabledAt) {
          · Deactivated: they cannot log in. Reactivate the account in the list.
        }
      </p>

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
      <h1>Account</h1>
      <p role="alert">The account could not be loaded: {{ error }}</p>
    } @else {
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
