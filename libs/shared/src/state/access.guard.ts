import { type EnvironmentProviders, inject, makeEnvironmentProviders } from '@angular/core';
import { type CanMatchFn, Router, type UrlSegment } from '@angular/router';
import { NEVER, type Observable, of, switchMap } from 'rxjs';
import type { ActionOf, Resource, ResourceType } from '@jost/models';
import { AFTER_ACCESS_CHANGED } from './access-events';
import { AccessStore } from './access.store';
import { authGuard } from './auth.guard';
import { LEAVE_APP } from './login-page';

/**
 * Lets a route match only if the account may do `action` on `resource`
 * (ADR 0012): visitors go to the login page first (authGuard), an account
 * without the permission to the site's start page. The decision is the
 * API's; the API refuses the same calls anyway, this only spares the page.
 *
 *   { path: 'dashboard', canMatch: [accessGuard('can_view', { type: 'app', id: 'playground' })], ... }
 *
 * The resource may come from the URL: canMatch runs before the route's
 * params exist, so it gets the segments, as in
 * `accessGuard('can_edit', segments => ({ type: 'trip', id: segments[1].path }))`.
 */
export function accessGuard<T extends ResourceType>(action: ActionOf<T>, resource: Resource<T> | ((segments: UrlSegment[]) => Resource<T>)): CanMatchFn {
  return (route, segments, current) => {
    const access = inject(AccessStore);
    const leaveApp = inject(LEAVE_APP);
    return (authGuard(route, segments, current) as Observable<boolean>).pipe(
      switchMap(() => access.decided(action, typeof resource === 'function' ? resource(segments) : resource)),
      switchMap(allowed => {
        if (allowed) return of(true);
        // As authGuard does: leave, and keep the navigation open instead of failing it
        leaveApp('/');
        return NEVER;
      }),
    );
  };
}

/**
 * Lets the route guards of the page shown decide again whenever the
 * account's access changed (ADR 0012), so a page it may no longer see is
 * left, for the login page once the session has ended. For every app that
 * routes and guards with accessGuard or authGuard.
 */
export function provideAccessRecheck(): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: AFTER_ACCESS_CHANGED,
      useFactory: () => {
        const router = inject(Router);
        // Not before the first navigation: there is no page to decide on yet
        return () => {
          if (router.navigated) void router.navigateByUrl(router.url, { onSameUrlNavigation: 'reload' });
        };
      },
    },
  ]);
}
