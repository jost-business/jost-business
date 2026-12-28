import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PRODUCTS, type Product, topicsOf } from '@jost/site/content';
import { PageHeadComponent, ScreenshotsComponent, SectionComponent, TagListComponent, TopicCardComponent } from '@jost/site/ui';

/** The case study of one product, which its route hands in. */
@Component({
  selector: 'jost-product-page',
  imports: [PageHeadComponent, RouterLink, ScreenshotsComponent, SectionComponent, TagListComponent, TopicCardComponent],
  template: `
    @let item = product();
    <jost-page-head kicker="Case study" [heading]="item.name" [intro]="item.intro">
      <!-- Other apps of the site: plain links, the router does not know them -->
      @for (link of item.liveLinks; track link.href) {
        <a class="on-dark" [href]="link.href">{{ link.label }}</a>
      }
    </jost-page-head>

    <jost-section heading="How it looks">
      <jost-screenshots [screenshots]="item.screenshots" />
    </jost-section>

    <jost-section heading="Decisions">
      <ol class="decisions">
        @for (decision of item.decisions; track decision.title) {
          <li>
            <h3>{{ decision.title }}</h3>
            <p class="problem">{{ decision.problem }}</p>
            <p>{{ decision.choice }}</p>
          </li>
        }
      </ol>
    </jost-section>

    <jost-section heading="The architecture behind it">
      <div class="cards">
        @for (topic of topics(); track topic.id) {
          <jost-topic-card [topic]="topic" />
        }
      </div>
    </jost-section>

    <jost-section heading="Built with">
      <jost-tag-list [tags]="item.tech" label="Technologies" />
    </jost-section>

    <jost-section heading="What I learned">
      <p class="learned">{{ item.learned }}</p>
      <p>
        <a [routerLink]="['/products', next().id]">Next: {{ next().name }}</a>
      </p>
    </jost-section>
  `,
  styleUrl: './pages.scss',
})
export class ProductPageComponent {
  readonly product = input.required<Product>();

  protected readonly topics = computed(() => topicsOf(this.product()));
  protected readonly next = computed(() => PRODUCTS[(PRODUCTS.indexOf(this.product()) + 1) % PRODUCTS.length]);
}
