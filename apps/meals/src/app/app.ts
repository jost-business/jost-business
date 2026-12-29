import { Component, CUSTOM_ELEMENTS_SCHEMA, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { MealsUpdateStore } from '@jost/meals/state';
import { UpdateNoticeComponent, updateNoticeEvents } from '@jost/shared';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, UpdateNoticeComponent],
  // <jost-header> is defined by the header app at runtime, not known to this build
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <!-- The site header, a web element that index.html loads from /components/header/ -->
    <jost-header></jost-header>
    <!-- Room at the bottom while the notice lies over it -->
    <main class="content" [class.under-notice]="update.notice()">
      <router-outlet />
    </main>
    <!-- Always there, so screen readers announce the notice when it appears -->
    <div class="update" role="status">
      @if (update.notice(); as kind) {
        <jost-update-notice [kind]="kind" (reloaded)="dispatch.reloadChosen()" (dismissed)="dispatch.dismissed()" />
      }
    </div>
  `,
  styleUrl: './app.scss',
})
export class App {
  protected readonly update = inject(MealsUpdateStore);
  protected readonly dispatch = injectDispatch(updateNoticeEvents);
}
