import type { Route } from '@angular/router';
import { ADMIN_ROUTES } from '@jost/admin/feature';
import { accessGuard } from '@jost/shared';

/**
 * Every page is for the site's admins (ADR 0012): visitors go to the login
 * page, other accounts to the site's start page. canMatch keeps the pages'
 * code from loading for them. The API decides every request on its own.
 */
export const APP_ROUTES: Route[] = [
  {
    path: '',
    canMatch: [accessGuard('can_view', { type: 'app', id: 'admin' })],
    children: ADMIN_ROUTES,
  },
];
