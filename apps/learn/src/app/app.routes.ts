import { Route, UrlSegment } from '@angular/router';
import { isLearnLanguage, LEARN_LANGUAGE_CODES } from '@jost/models';
import { accessGuard, authGuard } from '@jost/shared';
import { anySetGuard } from './any-set.guard';

/**
 * Capture is for editors. Editors are the site's admins and edit every set
 * (ADR 0013), so asking about one set answers it for all; the API decides on
 * the set in the path of every request.
 */
const captureGuard = accessGuard('can_capture', { type: 'set', id: LEARN_LANGUAGE_CODES[0] });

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
    loadComponent: () => import('@jost/learn/review').then(m => m.CardsPageComponent),
  },
  {
    path: 'srs',
    canMatch: [anySetGuard('can_learn', '/')],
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
    // Word wishes (ADR 0014): asked for by learners, written ahead by editors.
    // An account that only speaks a set has its part on Record
    path: 'wishes',
    canMatch: [anySetGuard('can_wish', '/record')],
    title: 'Wishes · Learn',
    loadComponent: () => import('@jost/learn/wishes').then(m => m.WishesPageComponent),
  },
  {
    // The wishes said into the microphone by the speakers of their set (ADR 0014)
    path: 'record',
    canMatch: [anySetGuard('can_record', '/')],
    title: 'Record · Learn',
    loadComponent: () => import('@jost/learn/wishes').then(m => m.RecordPageComponent),
  },
  {
    // The languages the account learns (ADR 0019) and those saved for offline use (ADR 0018)
    path: 'settings',
    canMatch: [authGuard],
    title: 'Settings · Learn',
    // The languages are chosen here; the switch above the pages has nothing to show on it
    data: { languageSwitch: false },
    loadComponent: () => import('@jost/learn/settings').then(m => m.SettingsPageComponent),
  },
  {
    path: 'capture',
    canMatch: [captureGuard],
    title: 'Capture · Learn',
    loadComponent: () => import('@jost/learn/capture').then(m => m.CapturePageComponent),
  },
  {
    // The set and the id come in as the page's inputs (withComponentInputBinding);
    // the set is the recording's, which need not be the language chosen
    path: 'capture/:language/:sourceId',
    canMatch: [(_route: Route, segments: UrlSegment[]) => isLearnLanguage(segments[1]?.path ?? ''), captureGuard],
    title: 'Mark words · Learn',
    loadComponent: () => import('@jost/learn/capture').then(m => m.MarkingPageComponent),
  },
  // Marking pages had no language in their address before: back to the list
  { path: 'capture/:sourceId', redirectTo: 'capture' },
  { path: '**', redirectTo: '' },
];
