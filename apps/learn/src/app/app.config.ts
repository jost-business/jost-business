import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { LEARN_ROUTES } from './app.routes';
import { provideAccessRecheck } from '@jost/shared';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(LEARN_ROUTES, withComponentInputBinding()),
    // Guards decide again when an admin changes this account's access (ADR 0012)
    provideAccessRecheck(),
    // XHR instead of fetch: only XHR reports upload progress, and recordings are large
    provideHttpClient(withXhr()),
    // Only the app shell is cached: slice 1 works online, offline comes in slice 2
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
