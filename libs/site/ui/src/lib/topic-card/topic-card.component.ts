import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ArchitectureTopic } from '@jost/site/content';

/** A part of the architecture in a list. The whole card leads to its page. */
@Component({
  selector: 'jost-topic-card',
  imports: [RouterLink],
  template: `
    @let item = topic();
    <article>
      <h3>
        <a [routerLink]="['/architecture', item.id]">{{ item.name }}</a>
      </h3>
      <p>{{ item.tagline }}</p>
    </article>
  `,
  styleUrl: './topic-card.component.scss',
})
export class TopicCardComponent {
  readonly topic = input.required<ArchitectureTopic>();
}
