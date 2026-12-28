import { NgOptimizedImage } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type Product, topicsOf } from '@jost/site/content';
import { TagListComponent } from '../tag-list/tag-list.component';

/**
 * A product in a list: a picture, what it is, what it is made of and which
 * parts of the architecture it uses. The card leads to the product's page,
 * the parts to their own.
 */
@Component({
  selector: 'jost-product-card',
  imports: [NgOptimizedImage, RouterLink, TagListComponent],
  template: `
    @let item = product();
    <article>
      @if (item.screenshots[0]; as shot) {
        <!-- Decoration here: the heading names the product, and its page describes the picture -->
        <div class="picture"><img [ngSrc]="shot.src" [width]="shot.width" [height]="shot.height" alt="" /></div>
      }
      <div class="text">
        <p class="status">{{ item.status }}</p>
        <h3>
          <a class="product" [routerLink]="['/products', item.id]">{{ item.name }}</a>
        </h3>
        <p class="tagline">{{ item.tagline }}</p>
        <jost-tag-list [tags]="item.tech.slice(0, 4)" [label]="'Technologies of ' + item.name" />
        <div class="topics">
          <p aria-hidden="true">Built on</p>
          <ul [attr.aria-label]="'Architecture behind ' + item.name">
            @for (topic of topics(); track topic.id) {
              <li>
                <a [routerLink]="['/architecture', topic.id]">{{ topic.short }}</a>
              </li>
            }
          </ul>
        </div>
      </div>
    </article>
  `,
  styleUrl: './product-card.component.scss',
})
export class ProductCardComponent {
  readonly product = input.required<Product>();

  protected readonly topics = computed(() => topicsOf(this.product()));
}
