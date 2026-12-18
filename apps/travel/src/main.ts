import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';

import { AppComponent } from './app/app.component';
import { APP_ROUTES } from './app/app.routes';
import { provideAccessRecheck } from '@jost/shared';

bootstrapApplication(AppComponent, {
  providers: [
    // Route params, query params and static data arrive as component inputs
    provideRouter(APP_ROUTES, withComponentInputBinding()),
    // Guards decide again when an admin changes this account's access (ADR 0012)
    provideAccessRecheck(),
    provideHttpClient(withFetch()),
  ],
}).catch(err => console.error(err));
