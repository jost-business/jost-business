import { NgOptimizedImage } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import type { Screenshot } from '@jost/site/content';

/** Pictures of a product with a line below each: phones side by side, wide ones below each other. */
@Component({
  selector: 'jost-screenshots',
  imports: [NgOptimizedImage],
  template: `
    <div class="shots" [class.upright]="upright()">
      @for (shot of screenshots(); track shot.src; let first = $first) {
        <figure>
          <img [ngSrc]="shot.src" [width]="shot.width" [height]="shot.height" [alt]="shot.alt" [priority]="first" />
          <figcaption>{{ shot.caption }}</figcaption>
        </figure>
      }
    </div>
  `,
  styleUrl: './screenshots.component.scss',
})
export class ScreenshotsComponent {
  readonly screenshots = input.required<readonly Screenshot[]>();

  protected readonly upright = computed(() => this.screenshots().every(shot => shot.height > shot.width));
}
