import { Component, input } from '@angular/core';

/**
 * The dark band at the top of a public page: its heading and what it is
 * about. Links go inside as content; something beside the text, such as a
 * portrait, gets the attribute `aside`.
 */
@Component({
  selector: 'jost-page-head',
  template: `
    <div>
      @if (kicker(); as text) {
        <p class="kicker">{{ text }}</p>
      }
      <h1>{{ heading() }}</h1>
      @if (intro(); as text) {
        <p class="intro">{{ text }}</p>
      }
      <div class="links"><ng-content /></div>
    </div>
    <ng-content select="[aside]" />
  `,
  styleUrl: './page-head.component.scss',
})
export class PageHeadComponent {
  /** Small line above the heading. */
  readonly kicker = input<string>();
  readonly heading = input.required<string>();
  readonly intro = input<string>();
}
