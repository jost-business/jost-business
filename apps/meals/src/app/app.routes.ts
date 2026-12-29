import type { Route } from '@angular/router';
import { MEALS_ROUTES } from '@jost/meals/feature';
import { accessGuard } from '@jost/shared';

/**
 * For the accounts an admin has turned the app on for (ADR 0021): visitors
 * go to the login page, other accounts to the site's start page. canMatch
 * keeps the pages' code from loading for them; the API decides every request
 * on its own.
 */
export const APP_ROUTES: Route[] = [
  {
    path: '',
    canMatch: [accessGuard('can_view', { type: 'app', id: 'meals' })],
    children: MEALS_ROUTES,
  },
  { path: '**', redirectTo: '' },
];
