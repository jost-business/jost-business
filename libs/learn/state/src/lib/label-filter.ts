import type { Router } from '@angular/router';
import type { Events } from '@ngrx/signals/events';
import { filter, from, map, merge, type Observable, of, take } from 'rxjs';
import { learnApiEvents } from './learn-events';
import type { LabelStore } from './label.store';

/** Puts the filter into the address (?labels=2,5), so a reload or a bookmark keeps it. */
export function showLabelsInUrl(router: Router, labelIds: number[]): Observable<boolean> {
  return from(router.navigate([], { queryParams: { labels: labelIds.join(',') || null }, queryParamsHandling: 'merge', replaceUrl: true }));
}

/**
 * Once the labels are known: the filter without the ids of labels that do
 * not exist (an old bookmark, a label deleted since). Emits only when that
 * leaves something out.
 */
export function knownLabels(events: Events, labels: InstanceType<typeof LabelStore>, labelIds: () => number[]): Observable<number[]> {
  return merge(of(null), events.on(learnApiEvents.labelsLoaded)).pipe(
    filter(() => labels.status() === 'ready'),
    take(1),
    map(() => labelIds().filter(id => labels.labels().some(label => label.id === id))),
    filter(known => known.length < labelIds().length),
  );
}
