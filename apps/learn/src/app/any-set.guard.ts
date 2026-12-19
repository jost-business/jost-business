import { inject } from '@angular/core';
import { type CanMatchFn, Router } from '@angular/router';
import { combineLatest, map, type Observable, switchMap } from 'rxjs';
import { type ActionOf, LEARN_LANGUAGE_CODES } from '@jost/models';
import { AccessStore, authGuard } from '@jost/shared';

/**
 * Opens a page for an account that may do its action in at least one set;
 * the page itself tells when the language chosen is not one of them.
 * Learn SRS (ADR 0017), wishing and recording (ADR 0014) are granted per
 * set. Without it anywhere, the account goes to `elsewhere`, not off the
 * app: everything else is there for it.
 */
export function anySetGuard(action: ActionOf<'set'>, elsewhere: string): CanMatchFn {
  return (route, segments, current) => {
    const access = inject(AccessStore);
    const router = inject(Router);
    return (authGuard(route, segments, current) as Observable<boolean>).pipe(
      // Asked together, so they go in one request
      switchMap(() => combineLatest(LEARN_LANGUAGE_CODES.map(id => access.decided(action, { type: 'set', id })))),
      map(answers => answers.includes(true) || router.parseUrl(elsewhere)),
    );
  };
}
