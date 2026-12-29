import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { type AdminAccountChanges, type AdminAccountCreate, type AdminAccountDto, PASSWORD_RULE } from '@jost/models';
import { AccountFormComponent } from './account-form.component';

const FATIMA: AdminAccountDto = {
  id: 'f1',
  email: 'fatima@example.com',
  name: 'Fatima',
  admin: false,
  sets: ['german'],
  srs: [],
  speaks: [],
  meals: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  lastLoginAt: null,
  disabledAt: null,
};

describe('AccountFormComponent', () => {
  function render(account: AdminAccountDto | null = null) {
    const fixture = TestBed.createComponent(AccountFormComponent);
    fixture.componentRef.setInput('account', account);
    const created: AdminAccountCreate[] = [];
    const changed: AdminAccountChanges[] = [];
    fixture.componentInstance.created.subscribe(value => created.push(value));
    fixture.componentInstance.changed.subscribe(value => changed.push(value));
    fixture.detectChanges();
    return { fixture, created, changed };
  }

  const learns = () => page.getByRole('group', { name: 'Learns' });
  const srs = () => page.getByRole('group', { name: /^Learn SRS/ });
  const speaks = () => page.getByRole('group', { name: /^Speaks/ });

  it('creates an account with e-mail, name, a password by the rule, and its sets', async () => {
    const { created } = render();

    await userEvent.fill(page.getByRole('textbox', { name: 'E-mail' }), 'fatima@example.com');
    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), ' Fatima ');
    await userEvent.fill(page.getByLabelText('Password'), 'short');
    await userEvent.click(learns().getByRole('checkbox', { name: 'German' }));
    await userEvent.click(speaks().getByRole('checkbox', { name: 'Darija' }));
    await userEvent.click(page.getByRole('button', { name: 'Create account' }));

    expect(created).toEqual([]);
    await expect.element(page.getByText(PASSWORD_RULE, { exact: true })).toBeVisible();
    // Said once, as the error: the hint below the field no longer repeats it
    await expect.element(page.getByText('Tell it to the person yourself.')).not.toHaveTextContent(PASSWORD_RULE);

    await userEvent.fill(page.getByLabelText('Password'), 'Long enough!');
    await userEvent.click(page.getByRole('button', { name: 'Create account' }));
    expect(created).toEqual([
      { email: 'fatima@example.com', name: 'Fatima', password: 'Long enough!', admin: false, sets: ['german'], srs: [], speaks: ['darija'], meals: false },
    ]);
  });

  it("changes an account's name, role, sets and the sets it speaks, without e-mail or password", async () => {
    const { changed } = render({ ...FATIMA, srs: ['german'], speaks: ['german'], meals: false });

    expect(page.getByRole('textbox', { name: 'E-mail' }).elements()).toHaveLength(0);
    expect(page.getByLabelText('Password').elements()).toHaveLength(0);
    await expect.element(learns().getByRole('checkbox', { name: 'German' })).toBeChecked();
    await expect.element(speaks().getByRole('checkbox', { name: 'German' })).toBeChecked();
    await userEvent.click(page.getByRole('checkbox', { name: /^Admin/ }));
    await userEvent.click(learns().getByRole('checkbox', { name: 'Darija' }));
    await userEvent.click(learns().getByRole('checkbox', { name: 'German' }));
    await userEvent.click(speaks().getByRole('checkbox', { name: 'Darija' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    // Learn SRS went with German
    expect(changed).toEqual([{ name: 'Fatima', admin: true, sets: ['darija'], srs: [], speaks: ['darija', 'german'], meals: false }]);
  });

  it('turns Learn SRS on only for a set the account learns', async () => {
    const { changed } = render(FATIMA);

    await expect.element(srs().getByRole('checkbox', { name: 'Darija' })).toBeDisabled();
    await expect.element(srs().getByRole('checkbox', { name: 'German' })).not.toBeChecked();
    await userEvent.click(srs().getByRole('checkbox', { name: 'German' }));
    await userEvent.click(learns().getByRole('checkbox', { name: 'Darija' }));
    await expect.element(srs().getByRole('checkbox', { name: 'Darija' })).toBeEnabled();
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    expect(changed).toEqual([{ name: 'Fatima', admin: false, sets: ['darija', 'german'], srs: ['german'], speaks: [], meals: false }]);
  });

  it('turns the Meals app on for an account', async () => {
    const { changed } = render(FATIMA);

    await userEvent.click(page.getByRole('checkbox', { name: /^Meals/ }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));

    expect(changed).toEqual([{ name: 'Fatima', admin: false, sets: ['german'], srs: [], speaks: [], meals: true }]);
  });

  it("shows the API's answer when it refused", async () => {
    const { fixture } = render();
    fixture.componentRef.setInput('error', 'There is an account with this e-mail already');
    fixture.detectChanges();

    await expect.element(page.getByRole('alert')).toHaveTextContent('There is an account with this e-mail already');
  });
});
