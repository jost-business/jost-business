import { NgOptimizedImage } from '@angular/common';
import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Product } from '@jost/site/content';
import { TagListComponent } from '../tag-list/tag-list.component';

/** A product in a list: a picture, what it is and what it is made of. The whole card leads to its page. */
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
          <a [routerLink]="['/products', item.id]">{{ item.name }}</a>
        </h3>
        <p class="tagline">{{ item.tagline }}</p>
        <jost-tag-list [tags]="item.tech.slice(0, 4)" [label]="'Technologies of ' + item.name" />
      </div>
    </article>
  `,
  styleUrl: './product-card.component.scss',
})
export class ProductCardComponent {
  readonly product = input.required<Product>();
}
