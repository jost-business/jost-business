import { Route } from '@angular/router';
import { accessGuard } from '@jost/shared';

/** Only for admins (ADR 0012). Visitors are sent to the login page and come back here afterwards. */
const playground = accessGuard('can_view', { type: 'app', id: 'playground' });

export const PLAYGROUND_ROUTES: Route[] = [
  {
    path: '',
    redirectTo: 'dashboard',
    pathMatch: 'full',
  },
  {
    path: 'dashboard',
    canMatch: [playground],
    loadComponent: () => import('../dashboard/dashboard.component').then(m => m.DashboardComponent),
  },
  {
    path: 'signals',
    canMatch: [playground],
    loadComponent: () => import('./playground.component').then(m => m.PlaygroundComponent),
  },
];
