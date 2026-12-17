import { Route } from '@angular/router';
import { accessGuard, authGuard } from '@jost/shared';

/** Capture is for editors of the set; it gets the language switch's set later. */
const captureGuard = accessGuard('can_capture', { type: 'set', id: 'darija' });

/**
 * Every page needs a login (ADR 0013): the cards are for the learners of
 * their set. canMatch keeps a page's code from loading for visitors; they go
 * to the login page. The API shows each account only the cards of its sets.
 */
export const LEARN_ROUTES: Route[] = [
  {
    // The start page (and the installed app's start): the cards of some
    // labels, shuffled, without rating. Rating has its own page, Learn SRS.
    path: '',
    pathMatch: 'full',
    canMatch: [authGuard],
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
    canMatch: [captureGuard],
    title: 'Capture · Learn',
    loadComponent: () => import('@jost/learn/capture').then(m => m.CapturePageComponent),
  },
  {
    // The id comes in as the page's sourceId input (withComponentInputBinding)
    path: 'capture/:sourceId',
    canMatch: [captureGuard],
    title: 'Mark words · Learn',
    loadComponent: () => import('@jost/learn/capture').then(m => m.MarkingPageComponent),
  },
  { path: '**', redirectTo: '' },
];
