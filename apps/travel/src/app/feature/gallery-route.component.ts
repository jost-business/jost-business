import { Component, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AccessStore } from '@jost/shared';
import { TravelGalleryComponent } from '@jost/travel/gallery';

/**
 * /gallery shows every photo, /gallery?trip=<id> one trip's, and
 * &label=<label> only that trip's photos with a label. The filters live in
 * the URL, so they survive a reload, can be shared as a link, and the back
 * button steps through what was looked at.
 */
@Component({
  selector: 'app-gallery-route',
  imports: [RouterLink, TravelGalleryComponent],
  styleUrl: './route-actions.scss',
  template: `
    @if (canEdit() && trip(); as trip) {
      <nav class="route-actions" aria-label="Trip actions">
        <a class="action" [routerLink]="['/trip', trip, 'edit']">Edit trip</a>
      </nav>
    }
    <jost-travel-gallery [tripId]="trip()" [label]="label()" [editable]="canEdit()" (tripChange)="select($event)" (labelChange)="selectLabel($event)" />
  `,
})
export class GalleryRouteComponent {
  private readonly router = inject(Router);
  private readonly access = inject(AccessStore);

  /** The ?trip= query parameter (withComponentInputBinding). */
  readonly trip = input<string>();
  /** The ?label= query parameter: only the trip's photos with this label. */
  readonly label = input<string>();

  /** Editing the selected trip and its photos needs a permission on it (ADR 0012). */
  protected readonly canEdit = this.access.can('can_edit', () => {
    const id = this.trip();
    return id ? { type: 'trip', id } : undefined;
  });

  /** Another trip; its photos have other labels, so the label filter goes. */
  protected select(trip: string | undefined): void {
    this.router.navigate(['/gallery'], { queryParams: trip ? { trip } : {} });
  }

  protected selectLabel(label: string | undefined): void {
    this.router.navigate(['/gallery'], { queryParams: { trip: this.trip(), label } });
  }
}
