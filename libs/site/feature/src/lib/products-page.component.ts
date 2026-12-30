import { Component } from '@angular/core';
import { ARCHITECTURE_OVERVIEW, ARCHITECTURE_TOPICS, PRODUCTS } from '@jost/site/content';
import { DiagramComponent, PageHeadComponent, ProductCardComponent, SectionComponent, TopicCardComponent } from '@jost/site/ui';

/** First the architecture, then the products that stand on it. */
@Component({
  selector: 'jost-products-page',
  imports: [DiagramComponent, PageHeadComponent, ProductCardComponent, SectionComponent, TopicCardComponent],
  template: `
    <jost-page-head
      kicker="Products"
      heading="Built, running, explained"
      intro="One architecture, and the products that stand on it. Each page shows how something works, which decisions it rests on and what they cost. No account needed."
    />
    <jost-section heading="The architecture">
      <div class="beside">
        <jost-diagram [diagram]="overview" />
        <div>
          <p>
            Everything on this domain comes from one repository and runs on one server: independent apps, one login, one set of rules and an AI model of its
            own. It is where I try out architecture and AI before I recommend them at work.
          </p>
          <div class="cards topics">
            @for (topic of topics; track topic.id) {
              <jost-topic-card [topic]="topic" />
            }
          </div>
        </div>
      </div>
    </jost-section>
    <jost-section heading="Built on it">
      <div class="cards">
        @for (product of products; track product.id) {
          <jost-product-card [product]="product" />
        }
      </div>
    </jost-section>
  `,
  styleUrl: './pages.scss',
})
export class ProductsPageComponent {
  protected readonly overview = ARCHITECTURE_OVERVIEW;
  protected readonly topics = ARCHITECTURE_TOPICS;
  protected readonly products = PRODUCTS;
}
