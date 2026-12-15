import { Component, input, output } from '@angular/core';

/**
 * Says that a new version of the app is ready ('ready'), or that this one
 * stopped working ('broken'); the user reloads when it suits them.
 */
@Component({
  selector: 'jost-update-notice',
  templateUrl: './update-notice.component.html',
  styleUrl: './update-notice.component.scss',
})
export class UpdateNoticeComponent {
  readonly kind = input.required<'ready' | 'broken'>();

  readonly reloaded = output<void>();
  readonly dismissed = output<void>();
}
