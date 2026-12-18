import type { Route } from '@angular/router';

/** The admin app's pages; the app puts them behind its access guard. */
export const ADMIN_ROUTES: Route[] = [
  { path: '', title: 'Accounts', loadComponent: () => import('./accounts-page.component').then(m => m.AccountsPageComponent) },
  { path: 'accounts/new', title: 'New account', loadComponent: () => import('./new-account-page.component').then(m => m.NewAccountPageComponent) },
  { path: 'accounts/:id', title: 'Account', loadComponent: () => import('./account-page.component').then(m => m.AccountPageComponent) },
  { path: 'accounts/:id/progress', title: 'Progress', loadComponent: () => import('./progress-page.component').then(m => m.ProgressPageComponent) },
  { path: '**', redirectTo: '' },
];
