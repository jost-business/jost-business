import { Component, type ElementRef, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type AdminAccountDto, LEARN_LANGUAGES, type LearnLanguage } from '@jost/models';
import { dateTime } from '../format';

/**
 * The site's accounts as a table: who they are, admin or not, the sets they
 * learn, when they last logged in. Deactivating asks first, in a dialog;
 * reactivating does not, it takes nothing away.
 */
@Component({
  selector: 'jost-account-list',
  imports: [RouterLink],
  templateUrl: './account-list.component.html',
  styleUrl: './account-list.component.scss',
})
export class AccountListComponent {
  readonly accounts = input.required<readonly AdminAccountDto[]>();
  /** The logged-in admin: their own row says so. */
  readonly me = input<string | undefined>();
  /** The account a change is being saved for: its buttons wait. */
  readonly busy = input<string | null>(null);

  readonly deactivated = output<AdminAccountDto>();
  readonly reactivated = output<AdminAccountDto>();

  protected readonly dateTime = dateTime;
  protected languageName(code: LearnLanguage): string {
    return LEARN_LANGUAGES[code].name;
  }
  protected readonly confirming = signal<AdminAccountDto | null>(null);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('confirmDialog');

  protected askToDeactivate(account: AdminAccountDto): void {
    this.confirming.set(account);
    this.dialog().nativeElement.showModal();
  }

  protected confirm(): void {
    const account = this.confirming();
    if (account) this.deactivated.emit(account);
    this.dialog().nativeElement.close();
  }
}
