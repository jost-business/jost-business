import { Component, input } from '@angular/core';

/** A part of a public page under its own heading. */
@Component({
  selector: 'jost-section',
  template: `
    <section>
      <h2>{{ heading() }}</h2>
      <ng-content />
    </section>
  `,
  styleUrl: './section.component.scss',
})
export class SectionComponent {
  readonly heading = input.required<string>();
}
