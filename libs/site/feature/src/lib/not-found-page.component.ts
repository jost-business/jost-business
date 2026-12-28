import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PageHeadComponent } from '@jost/site/ui';

@Component({
  selector: 'jost-not-found-page',
  imports: [PageHeadComponent, RouterLink],
  template: `
    <jost-page-head kicker="404" heading="Page not found" intro="There is nothing at this address. It may have moved, or the link has a typo.">
      <a class="on-dark strong" routerLink="/">To the start page</a>
      <a class="on-dark" routerLink="/products">Products</a>
    </jost-page-head>
  `,
  styleUrl: './pages.scss',
})
export class NotFoundPageComponent {}
