import type { Route } from '@angular/router';
import { PRODUCTS, PROFILE, type PageMeta } from '@jost/site/content';

const page = (description: string, preview: string): { meta: PageMeta } => ({ meta: { description, image: `/previews/${preview}.png` } });

/**
 * The public pages. Each product has a route of its own rather than a
 * parameter: the build knows every address to prerender, and an unknown one
 * is simply not found.
 */
export const SITE_ROUTES: Route[] = [
  {
    path: '',
    pathMatch: 'full',
    title: `${PROFILE.name} – ${PROFILE.role}`,
    data: page(`${PROFILE.claim} See the products I built and the decisions behind them.`, 'home'),
    loadComponent: () => import('./home-page.component').then(m => m.HomePageComponent),
  },
  {
    path: 'products',
    title: 'Products – Jost',
    data: page('Apps I designed, built and run: what they are for, how they look and which architecture decisions they rest on.', 'products'),
    loadComponent: () => import('./products-page.component').then(m => m.ProductsPageComponent),
  },
  ...PRODUCTS.map(product => ({
    path: `products/${product.id}`,
    title: `${product.name} – Jost`,
    data: { product, ...page(`${product.tagline}. A case study with screenshots and architecture decisions.`, product.id) },
    loadComponent: () => import('./product-page.component').then(m => m.ProductPageComponent),
  })),
  {
    path: 'about',
    title: 'About – Jost',
    data: {
      profile: PROFILE,
      ...page(`${PROFILE.role} with more than 20 years of experience: how I work, and what I do when I am not building software.`, 'about'),
    },
    loadComponent: () => import('./about-page.component').then(m => m.AboutPageComponent),
  },
  // Prerendered as the page the server answers unknown addresses with
  { path: '404', title: 'Page not found – Jost', loadComponent: () => import('./not-found-page.component').then(m => m.NotFoundPageComponent) },
  { path: '**', title: 'Page not found – Jost', loadComponent: () => import('./not-found-page.component').then(m => m.NotFoundPageComponent) },
];
