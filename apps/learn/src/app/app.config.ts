import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { LEARN_ROUTES } from './app.routes';
import { provideAccessRecheck } from '@jost/shared';
import { offlineInterceptor } from '@jost/learn/state';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(LEARN_ROUTES, withComponentInputBinding()),
    // Guards decide again when an admin changes this account's access (ADR 0012)
    provideAccessRecheck(),
    // XHR instead of fetch: only XHR reports upload progress, and recordings are large.
    // Without a connection the cards pages read what was saved for offline use (ADR 0018)
    provideHttpClient(withXhr(), withInterceptors([offlineInterceptor])),
    // The app shell and the site header; the cards come from IndexedDB (ADR 0018)
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
