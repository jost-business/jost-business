import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // No service worker: nothing is meant to work offline, and every visit
    // should get the newest version (index.html is never cached, nginx.conf)
    provideHttpClient(withFetch()),
  ],
};
