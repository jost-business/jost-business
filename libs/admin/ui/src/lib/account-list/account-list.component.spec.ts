import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { AdminAccountDto } from '@jost/models';
import { AccountListComponent } from './account-list.component';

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
const ME: AdminAccountDto = { ...FATIMA, id: 'me', email: 'me@example.com', name: 'Jost', admin: true, sets: ['darija', 'german'] };

describe('AccountListComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  function render(accounts: AdminAccountDto[]) {
    const fixture = TestBed.createComponent(AccountListComponent);
    fixture.componentRef.setInput('accounts', accounts);
    fixture.componentRef.setInput('me', 'me');
    const deactivated: AdminAccountDto[] = [];
    const reactivated: AdminAccountDto[] = [];
    fixture.componentInstance.deactivated.subscribe(account => deactivated.push(account));
    fixture.componentInstance.reactivated.subscribe(account => reactivated.push(account));
    fixture.detectChanges();
    return { fixture, deactivated, reactivated };
  }

  it('lists each account with its role, sets and links to change it and see its progress', async () => {
    render([ME, FATIMA]);

    await expect.element(page.getByRole('link', { name: 'Fatima' })).toBeVisible();
    const cells = page
      .getByRole('row')
      .elements()
      .slice(1)
      .map(row => [...row.querySelectorAll('td')].map(cell => cell.innerText.replace(/\s+/g, ' ').trim()));
    expect(cells).toEqual([
      ['Admin', 'Darija German', '–', 'Progress Deactivate'],
      ['User', 'German', '–', 'Progress Deactivate'],
    ]);
    // As a screen reader names the row: the tag apart from the name
    await expect.element(page.getByRole('rowheader', { name: /^Jost you\s*me@example\.com$/ })).toBeVisible();
    await expect.element(page.getByRole('rowheader', { name: /^Fatima\s*fatima@example\.com$/ })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Fatima' })).toHaveAttribute('href', '/accounts/f1');
    await expect.element(page.getByRole('link', { name: 'Progress of Fatima' })).toHaveAttribute('href', '/accounts/f1/progress');
  });

  it('lists the sets one by one, and a dash for an account without any', async () => {
    render([ME, { ...FATIMA, sets: [] }]);

    const sets = page.getByRole('list', { name: 'Sets of Jost' }).getByRole('listitem');
    expect(sets.elements().map(item => item.textContent?.trim())).toEqual(['Darija', 'German']);
    await expect.element(page.getByRole('list', { name: 'Sets of Fatima' })).not.toBeInTheDocument();
    await expect.element(page.getByRole('link', { name: 'Progress of Fatima' })).not.toBeInTheDocument();
  });

  it('deactivates only after asking, with the safe choice focused', async () => {
    const { deactivated } = render([FATIMA]);

    await userEvent.click(page.getByRole('button', { name: 'Deactivate Fatima' }));
    const dialog = page.getByRole('dialog', { name: 'Deactivate Fatima?' });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Keep it active' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(deactivated).toEqual([]);

    await userEvent.click(page.getByRole('button', { name: 'Deactivate Fatima' }));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }));
    expect(deactivated).toEqual([FATIMA]);
  });

  it('reactivates a deactivated account at once', async () => {
    const { reactivated } = render([{ ...FATIMA, disabledAt: '2026-12-18T08:00:00.000Z' }]);

    // Next to the name, so a screen reader hears it with the row
    await expect.element(page.getByRole('rowheader', { name: /^Fatima Deactivated\s*fatima@example\.com$/ })).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Reactivate Fatima' }));
    expect(reactivated.map(account => account.id)).toEqual(['f1']);
  });
});
