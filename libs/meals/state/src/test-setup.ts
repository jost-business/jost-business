import '@angular/compiler';
import '@analogjs/vitest-angular/setup-snapshots';
import { setupTestBed } from '@analogjs/vitest-angular/setup-testbed';
import { NEVER } from 'rxjs';
import { ACCOUNT_EVENTS } from '@jost/shared';

// The account's event stream would ask for the session and open an EventSource;
// a test that needs its events provides its own
setupTestBed({ providers: [{ provide: ACCOUNT_EVENTS, useValue: NEVER }] });
