import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AdminAccountDto } from '@jost/models';

/**
 * The head of one account's page: its name as the page heading, its role and
 * state as chips, the e-mail it logs in with, and the way to its progress.
 */
@Component({
  selector: 'jost-account-heading',
  imports: [RouterLink],
  templateUrl: './account-heading.component.html',
  styleUrl: './account-heading.component.scss',
})
export class AccountHeadingComponent {
  readonly account = input.required<AdminAccountDto>();
}
