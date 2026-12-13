import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { LOGIN_PAGE } from '@jost/shared';
import { LEARN_ROUTES } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(LEARN_ROUTES, withComponentInputBinding()),
    // XHR instead of fetch: only XHR reports upload progress, and recordings are large
    provideHttpClient(withXhr()),
    // The login page belongs to the travel app. On the dev server that is another
    // port; the session cookie is shared, since cookies do not care about ports
    ...(isDevMode() ? [{ provide: LOGIN_PAGE, useValue: { href: 'http://localhost:4310/login' } }] : []),
    // Only the app shell is cached: slice 1 works online, offline comes in slice 2
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
