import { Component, ElementRef, input, output, viewChild } from '@angular/core';
import type { RouteMap } from '@jost/models';

/**
 * The route of a road trip as a tile above its photos. A click shows the map
 * as big as the window allows, in a modal dialog: the browser keeps the focus
 * in it and closes it with Escape.
 *
 * With `editable` it offers to replace or remove the map; the page around it
 * does the saving.
 */
@Component({
  selector: 'jost-route-map',
  templateUrl: './route-map.component.html',
  styleUrl: './route-map.component.scss',
})
export class RouteMapComponent {
  readonly map = input.required<RouteMap>();
  /** Where the route went, for the alt text. */
  readonly destination = input('');
  readonly editable = input(false);
  /** While a change is being saved. */
  readonly busy = input(false);
  /** A new picture was chosen to replace the map. */
  readonly replaceRequested = output<File>();
  readonly removeRequested = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected open(): void {
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected fileChosen(input: HTMLInputElement): void {
    const file = input.files?.[0];
    if (file) this.replaceRequested.emit(file);
    input.value = ''; // so choosing the same file again fires change again
  }
}
