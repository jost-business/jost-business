import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ARCHITECTURE_TOPICS, type ArchitectureTopic, PRODUCTS } from '@jost/site/content';
import { DiagramComponent, PageHeadComponent, SectionComponent } from '@jost/site/ui';

/** One part of the architecture, which its route hands in. */
@Component({
  selector: 'jost-topic-page',
  imports: [DiagramComponent, PageHeadComponent, RouterLink, SectionComponent],
  template: `
    @let item = topic();
    <jost-page-head kicker="Architecture" [heading]="item.name" [intro]="item.intro" />

    <jost-section heading="How it works">
      <div class="beside">
        <jost-diagram [diagram]="item.diagram" />
        <ol class="decisions">
          @for (point of item.points; track point.title) {
            <li>
              <h3>{{ point.title }}</h3>
              <p>{{ point.text }}</p>
            </li>
          }
        </ol>
      </div>
    </jost-section>

    <jost-section heading="The alternatives">
      <div class="cards">
        @for (alternative of item.rejected; track alternative.title) {
          <div>
            <h3>{{ alternative.title }}</h3>
            <p>{{ alternative.reason }}</p>
          </div>
        }
      </div>
    </jost-section>

    <jost-section heading="What it costs">
      <p>{{ item.price }}</p>
    </jost-section>

    <jost-section heading="See it at work">
      <ul class="links">
        @for (product of usedBy(); track product.id) {
          <li>
            <a [routerLink]="['/products', product.id]">{{ product.name }}</a>
          </li>
        }
      </ul>
      <p>
        <a [routerLink]="['/architecture', next().id]">Next: {{ next().name }}</a>
      </p>
      <p><a routerLink="/products">The whole architecture</a></p>
    </jost-section>
  `,
  styleUrl: './pages.scss',
})
export class TopicPageComponent {
  readonly topic = input.required<ArchitectureTopic>();

  protected readonly usedBy = computed(() => PRODUCTS.filter(product => product.topics.includes(this.topic().id)));
  protected readonly next = computed(() => ARCHITECTURE_TOPICS[(ARCHITECTURE_TOPICS.indexOf(this.topic()) + 1) % ARCHITECTURE_TOPICS.length]);
}
