import { Component, CUSTOM_ELEMENTS_SCHEMA, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { AppUpdateStore, updateNoticeEvents } from '@jost/learn/state';
import { UpdateNoticeComponent } from '@jost/learn/ui';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, UpdateNoticeComponent],
  // <jost-header> is defined by the header app at runtime, not known to this build
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly update = inject(AppUpdateStore);
  protected readonly dispatch = injectDispatch(updateNoticeEvents);
}
