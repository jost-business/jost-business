import { Route } from '@angular/router';
import { authGuard } from '@jost/shared';

/**
 * Everything here is personal, so every page needs a login. canMatch keeps
 * a page's code from loading for visitors; they go to the login page.
 */
export const LEARN_ROUTES: Route[] = [
  {
    path: '',
    pathMatch: 'full',
    canMatch: [authGuard],
    title: 'Learn',
    loadComponent: () => import('@jost/learn/review').then(m => m.ReviewPageComponent),
  },
  {
    path: 'browse',
    canMatch: [authGuard],
    title: 'Browse · Learn',
    loadComponent: () => import('@jost/learn/review').then(m => m.BrowsePageComponent),
  },
  {
    path: 'words',
    canMatch: [authGuard],
    title: 'Words · Learn',
    loadComponent: () => import('@jost/learn/words').then(m => m.WordsPageComponent),
  },
  {
    path: 'capture',
    canMatch: [authGuard],
    title: 'Capture · Learn',
    loadComponent: () => import('@jost/learn/capture').then(m => m.CapturePageComponent),
  },
  {
    // The id comes in as the page's sourceId input (withComponentInputBinding)
    path: 'capture/:sourceId',
    canMatch: [authGuard],
    title: 'Mark words · Learn',
    loadComponent: () => import('@jost/learn/capture').then(m => m.MarkingPageComponent),
  },
  { path: '**', redirectTo: '' },
];
