import { inject } from '@angular/core';
import { Route, Router } from '@angular/router';
import { accessGuard } from '@jost/shared';
import { SITE } from '@jost/models';
import { DashboardRouteComponent } from './dashboard-route.component';

/**
 * The dashboard is the landing page, so it ships in the main bundle. Every
 * other page is a lazy route: its code, and libraries only it uses (Leaflet
 * for the visa-free map), load the first time someone opens it.
 */
export const TRAVEL_ROUTES: Route[] = [
  {
    path: '',
    redirectTo: 'dashboard',
    pathMatch: 'full',
  },
  {
    path: 'dashboard',
    component: DashboardRouteComponent,
  },
  {
    path: 'gallery',
    loadComponent: () => import('./gallery-route.component').then(m => m.GalleryRouteComponent),
  },
  {
    path: 'visa-free',
    loadComponent: () => import('@jost/travel/visa-free').then(m => m.TravelVisaFreeComponent),
  },
  {
    path: 'e-visa',
    loadComponent: () => import('@jost/travel/e-visa').then(m => m.TravelEVisaComponent),
  },
  // Editing needs a permission (ADR 0012). canMatch keeps the editor's code
  // from even loading for others; visitors are sent to the login page.
  {
    path: 'trips/new',
    canMatch: [accessGuard('can_create_trip', SITE)],
    loadComponent: () => import('./trip-editor-route.component').then(m => m.TripEditorRouteComponent),
  },
  {
    path: 'trip/:id/edit',
    canMatch: [accessGuard('can_edit', segments => ({ type: 'trip', id: segments[1].path }))],
    loadComponent: () => import('./trip-editor-route.component').then(m => m.TripEditorRouteComponent),
  },
  {
    // Old links to a trip's own page: its photos are in the gallery now
    path: 'trip/:id',
    redirectTo: ({ params }) => inject(Router).createUrlTree(['/gallery'], { queryParams: { trip: params['id'] } }),
  },
];
