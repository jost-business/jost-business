import { InjectionToken } from '@angular/core';

/** The site's one login page, served by the API for every app (ADR 0007). */
export const LOGIN_PATH = '/login';

/**
 * Leaves this app for another page of the site, with a full page load. A
 * token so tests can watch it instead of leaving the test page.
 */
export const LEAVE_APP = new InjectionToken<(href: string) => void>('LEAVE_APP', {
  providedIn: 'root',
  factory: () => href => window.location.assign(href),
});

/**
 * The login page with the page to come back to afterwards. `returnUrl` is a
 * path on this site including the app's base href, like /learn/capture.
 */
export function loginHref(returnUrl: string): string {
  return `${LOGIN_PATH}?returnUrl=${encodeURIComponent(returnUrl)}`;
}
