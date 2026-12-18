import { formatDate } from '@angular/common';
import { inject, LOCALE_ID, Pipe, type PipeTransform } from '@angular/core';

/**
 * What names a recording, which has no name of its own (ADR 0015): when it
 * was made, to the minute, in local time. One place, so the list, the
 * marking page and their dialogs always say the same.
 */
@Pipe({ name: 'recordingName' })
export class RecordingNamePipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);

  transform(createdAt: Date | string): string {
    return formatDate(createdAt, 'd MMM y, HH:mm', this.locale);
  }
}
