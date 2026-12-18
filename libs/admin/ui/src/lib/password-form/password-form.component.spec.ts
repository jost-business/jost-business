import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { PASSWORD_RULE } from '@jost/models';
import { PasswordFormComponent } from './password-form.component';

describe('PasswordFormComponent', () => {
  it('sets a password only when it follows the rule and is typed twice the same', async () => {
    const fixture = TestBed.createComponent(PasswordFormComponent);
    const submitted: string[] = [];
    fixture.componentInstance.submitted.subscribe(password => submitted.push(password));
    fixture.detectChanges();

    await userEvent.fill(page.getByLabelText('New password'), 'Long enough!');
    await userEvent.fill(page.getByLabelText('Repeat the new password'), 'Long enough?');
    await userEvent.click(page.getByRole('button', { name: 'Set password' }));
    expect(submitted).toEqual([]);
    await expect.element(page.getByText('Not the same password.')).toBeVisible();

    await userEvent.fill(page.getByLabelText('Repeat the new password'), 'Long enough!');
    await userEvent.click(page.getByRole('button', { name: 'Set password' }));
    expect(submitted).toEqual(['Long enough!']);

    // Saved: the form empties
    fixture.componentRef.setInput('saved', 1);
    fixture.detectChanges();
    await expect.element(page.getByLabelText('New password')).toHaveValue('');
  });

  it('says the rule once: as a hint, or as the error once it is broken', async () => {
    const fixture = TestBed.createComponent(PasswordFormComponent);
    fixture.detectChanges();

    await expect.element(page.getByText(`${PASSWORD_RULE}. The account is logged out everywhere.`)).toBeVisible();

    await userEvent.fill(page.getByLabelText('New password'), 'short');
    await userEvent.click(page.getByRole('button', { name: 'Set password' }));
    await expect.element(page.getByText(PASSWORD_RULE, { exact: true })).toBeVisible();
    await expect.element(page.getByText('The account is logged out everywhere.')).not.toHaveTextContent(PASSWORD_RULE);
  });
});
