import { Component } from '@angular/core';
import { PRODUCTS } from '@jost/site/content';
import { PageHeadComponent, ProductCardComponent, SectionComponent } from '@jost/site/ui';

@Component({
  selector: 'jost-products-page',
  imports: [PageHeadComponent, ProductCardComponent, SectionComponent],
  template: `
    <jost-page-head
      kicker="Products"
      heading="Built, running, explained"
      intro="Each product solves a real problem of mine. Its page shows how it looks and which decisions it rests on, with what they cost. No account needed."
    />
    <jost-section heading="All products">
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
  protected readonly products = PRODUCTS;
}
