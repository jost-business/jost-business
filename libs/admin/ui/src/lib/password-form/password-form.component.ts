import { Component, effect, input, output, signal, untracked } from '@angular/core';
import { form, FormField, FormRoot, validate } from '@angular/forms/signals';
import { isAcceptablePassword, PASSWORD_RULE } from '@jost/models';

/**
 * A new password for an account, typed twice. Saving it logs the account
 * out everywhere; the admin tells the person the new one.
 */
@Component({
  selector: 'jost-password-form',
  imports: [FormField, FormRoot],
  templateUrl: './password-form.component.html',
  styleUrl: './password-form.component.scss',
})
export class PasswordFormComponent {
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  /** Changes when a password was saved: the form empties. */
  readonly saved = input(0);

  readonly submitted = output<string>();

  protected readonly passwordRule = PASSWORD_RULE;
  protected readonly model = signal({ password: '', repeated: '' });
  protected readonly fields = form(this.model, path => {
    validate(path.password, ({ value }) => (isAcceptablePassword(value()) ? null : { kind: 'rule', message: PASSWORD_RULE }));
    validate(path.repeated, ({ value, valueOf }) => (value() === valueOf(path.password) ? null : { kind: 'repeat', message: 'Not the same password.' }));
  });

  constructor() {
    effect(() => {
      this.saved();
      untracked(() => {
        this.model.set({ password: '', repeated: '' });
        this.fields().reset();
      });
    });
  }

  protected save(): void {
    if (this.fields().invalid()) {
      this.fields().markAsTouched();
      return;
    }
    this.submitted.emit(this.model().password);
  }
}
