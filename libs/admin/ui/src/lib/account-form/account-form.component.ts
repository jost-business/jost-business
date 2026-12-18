import { Component, effect, input, linkedSignal, output, untracked } from '@angular/core';
import { email, form, FormField, FormRoot, maxLength, required, validate } from '@angular/forms/signals';
import {
  type AdminAccountChanges,
  type AdminAccountCreate,
  type AdminAccountDto,
  isAcceptablePassword,
  LEARN_LANGUAGE_CODES,
  LEARN_LANGUAGES,
  type LearnLanguage,
  PASSWORD_RULE,
} from '@jost/models';

interface AccountModel {
  email: string;
  name: string;
  password: string;
  admin: boolean;
  sets: Record<LearnLanguage, boolean>;
}

/**
 * An account's name, admin role and sets; for a new account also its e-mail
 * and first password. The rules are the API's (account-schema.ts), the
 * password rule the very same function.
 */
@Component({
  selector: 'jost-account-form',
  imports: [FormField, FormRoot],
  templateUrl: './account-form.component.html',
  styleUrl: './account-form.component.scss',
})
export class AccountFormComponent {
  /** The account to change; none for a new one. */
  readonly account = input<AdminAccountDto | null>(null);
  readonly busy = input(false);
  /** What the API answered to the last save, when it refused. */
  readonly error = input<string | null>(null);

  readonly created = output<AdminAccountCreate>();
  readonly changed = output<AdminAccountChanges>();

  protected readonly languages = LEARN_LANGUAGE_CODES.map(code => ({ code, name: LEARN_LANGUAGES[code].name }));
  protected readonly passwordRule = PASSWORD_RULE;

  protected readonly model = linkedSignal<AccountModel>(() => {
    const account = this.account();
    return {
      email: account?.email ?? '',
      name: account?.name ?? '',
      password: '',
      admin: account?.admin ?? false,
      sets: Object.fromEntries(LEARN_LANGUAGE_CODES.map(code => [code, account?.sets.includes(code) ?? false])) as Record<LearnLanguage, boolean>,
    };
  });

  protected readonly fields = form(this.model, path => {
    required(path.name, { message: 'Give the name.' });
    validate(path.name, ({ value }) => (value() !== '' && value().trim() === '' ? { kind: 'blank', message: 'Give the name.' } : null));
    maxLength(path.name, 100, { message: 'At most 100 characters.' });
    // Only a new account has its e-mail and password set here
    validate(path.email, ({ value }) => (!this.account() && value().trim() === '' ? { kind: 'required', message: 'Give the e-mail address.' } : null));
    email(path.email, { message: 'This is not an e-mail address.' });
    validate(path.password, ({ value }) => (!this.account() && !isAcceptablePassword(value()) ? { kind: 'rule', message: PASSWORD_RULE } : null));
  });

  constructor() {
    // Another account (or the same one as saved): an untouched form shows no errors
    effect(() => {
      this.account();
      untracked(() => this.fields().reset());
    });
  }

  protected save(): void {
    if (this.fields().invalid()) {
      this.fields().markAsTouched();
      return;
    }
    const { email, name, password, admin, sets } = this.model();
    const chosen = LEARN_LANGUAGE_CODES.filter(code => sets[code]);
    if (this.account()) this.changed.emit({ name: name.trim(), admin, sets: chosen });
    else this.created.emit({ email: email.trim(), name: name.trim(), password, admin, sets: chosen });
  }
}
