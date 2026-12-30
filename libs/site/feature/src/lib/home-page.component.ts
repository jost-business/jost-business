import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ARCHITECTURE_TOPICS, PRODUCTS, PROFILE } from '@jost/site/content';
import { PageHeadComponent, ProductCardComponent, SectionComponent, TopicCardComponent } from '@jost/site/ui';

/** The first page: who this is, how they build, and the products as proof. */
@Component({
  selector: 'jost-home-page',
  imports: [PageHeadComponent, ProductCardComponent, RouterLink, SectionComponent, TopicCardComponent],
  template: `
    <jost-page-head [kicker]="profile.name" [heading]="profile.role" [intro]="profile.claim">
      <a class="on-dark strong" routerLink="/products">See the products</a>
      <a class="on-dark" routerLink="/about">About me</a>
    </jost-page-head>

    <jost-section heading="AI at work here">
      <div class="cards">
        @for (use of profile.aiAtWork; track use.title) {
          <div>
            <h3>{{ use.title }}</h3>
            <p>{{ use.text }}</p>
          </div>
        }
      </div>
      <p class="more"><a [routerLink]="['/architecture', 'ai-models']">How the models run and compare</a></p>
    </jost-section>

    <jost-section heading="Architecture">
      <div class="cards">
        @for (topic of topics; track topic.id) {
          <jost-topic-card [topic]="topic" />
        }
      </div>
    </jost-section>

    <jost-section heading="Products">
      <div class="cards">
        @for (product of products; track product.id) {
          <jost-product-card [product]="product" />
        }
      </div>
    </jost-section>

    <jost-section heading="What I bring">
      <div class="cards">
        @for (strength of profile.strengths; track strength.title) {
          <div>
            <h3>{{ strength.title }}</h3>
            <p>{{ strength.text }}</p>
          </div>
        }
      </div>
    </jost-section>
  `,
  styleUrl: './pages.scss',
})
export class HomePageComponent {
  protected readonly profile = PROFILE;
  protected readonly topics = ARCHITECTURE_TOPICS;
  protected readonly products = PRODUCTS;
}
