import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withFetch } from '@angular/common/http';

import { AppComponent } from './app/app.component';
import { APP_ROUTES } from './app/app.routes';
import { provideAccessRecheck } from '@jost/shared';

bootstrapApplication(AppComponent, {
  providers: [
    provideRouter(APP_ROUTES),
    // Guards decide again when an admin changes this account's access (ADR 0012)
    provideAccessRecheck(),
    // The auth guard asks the API whether there is a session
    provideHttpClient(withFetch()),
  ],
}).catch(err => console.error(err));
