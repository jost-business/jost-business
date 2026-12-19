import { inject } from '@angular/core';
import { type CanMatchFn, Router } from '@angular/router';
import { combineLatest, map, type Observable, switchMap } from 'rxjs';
import { LEARN_LANGUAGE_CODES } from '@jost/models';
import { AccessStore, authGuard } from '@jost/shared';

/**
 * Learn SRS is granted per learner and set (ADR 0017): the page opens for
 * an account with it in at least one of its sets. The page itself tells
 * when the language chosen is not one of them. Without it anywhere, the
 * account goes to the cards, not off the app: everything else is there for it.
 */
export const srsGuard: CanMatchFn = (route, segments, current) => {
  const access = inject(AccessStore);
  const router = inject(Router);
  return (authGuard(route, segments, current) as Observable<boolean>).pipe(
    // Asked together, so they go in one request
    switchMap(() => combineLatest(LEARN_LANGUAGE_CODES.map(id => access.decided('can_learn', { type: 'set', id })))),
    map(answers => answers.includes(true) || router.parseUrl('/')),
  );
};
