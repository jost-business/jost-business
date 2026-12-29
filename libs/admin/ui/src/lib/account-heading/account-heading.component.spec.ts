import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page } from 'vitest/browser';
import type { AdminAccountDto } from '@jost/models';
import { AccountHeadingComponent } from './account-heading.component';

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

describe('AccountHeadingComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  function render(account: AdminAccountDto) {
    const fixture = TestBed.createComponent(AccountHeadingComponent);
    fixture.componentRef.setInput('account', account);
    fixture.detectChanges();
  }

  it('names the account with its role and e-mail and leads to its progress', async () => {
    render(FATIMA);

    await expect.element(page.getByRole('heading', { level: 1, name: 'Fatima', exact: true })).toBeVisible();
    await expect.element(page.getByText('User', { exact: true })).toBeVisible();
    await expect.element(page.getByText('fatima@example.com')).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Progress of Fatima' })).toHaveAttribute('href', '/accounts/f1/progress');
    await expect.element(page.getByText('Deactivated')).not.toBeInTheDocument();
  });

  it('says when the account is deactivated, and has no progress link without a set', async () => {
    render({ ...FATIMA, admin: true, sets: [], disabledAt: '2026-12-18T08:00:00.000Z' });

    await expect.element(page.getByText('Admin', { exact: true })).toBeVisible();
    await expect.element(page.getByText('Deactivated', { exact: true })).toBeVisible();
    await expect.element(page.getByText('They cannot log in. Reactivate the account in the list.')).toBeVisible();
    await expect.element(page.getByRole('link', { name: /Progress/ })).not.toBeInTheDocument();
  });
});
