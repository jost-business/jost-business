import { Route } from '@angular/router';
import { authGuard } from '@jost/shared';

/**
 * Everything here is personal, so the pages need a login, except going
 * through the cards: visitors see the shared ones there (ADR 0011). canMatch
 * keeps a page's code from loading for visitors; they go to the login page.
 */
export const LEARN_ROUTES: Route[] = [
  {
    // The start page (and the installed app's start): the cards of some
    // labels, shuffled, without rating. Rating has its own page, Learn SRS.
    path: '',
    pathMatch: 'full',
    title: 'Learn',
    loadComponent: () => import('@jost/learn/review').then(m => m.BrowsePageComponent),
  },
  {
    path: 'srs',
    canMatch: [authGuard],
    title: 'Learn SRS · Learn',
    loadComponent: () => import('@jost/learn/review').then(m => m.ReviewPageComponent),
  },
  // Browsing had its own address before it became the start page
  { path: 'browse', redirectTo: '' },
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
