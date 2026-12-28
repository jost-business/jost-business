import { DOCUMENT, inject, Service } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { type ActivatedRouteSnapshot, type RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { type PageMeta, SITE_ORIGIN } from '@jost/site/content';

/**
 * Fills a page's head from its route: title, description, preview for shared
 * links and its canonical address. The router calls it after every
 * navigation, in the build too, so all of it is in the prerendered HTML,
 * where services like LinkedIn read it without running JavaScript.
 */
@Service()
export class PageHeadStrategy extends TitleStrategy {
  private readonly document = inject(DOCUMENT);
  private readonly meta = inject(Meta);

  override updateTitle(state: RouterStateSnapshot): void {
    const title = this.buildTitle(state) ?? 'Jost';
    const page = pageMeta(state.root);
    this.document.title = title;

    if (!page) {
      // Not found: nothing to share or to index
      this.meta.updateTag({ name: 'robots', content: 'noindex' });
      return;
    }
    this.meta.removeTag('name="robots"');

    const url = SITE_ORIGIN + state.url.split(/[?#]/)[0];
    this.canonical().href = url;
    this.meta.updateTag({ name: 'description', content: page.description });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:site_name', content: 'jost.business' });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: page.description });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:image', content: SITE_ORIGIN + page.image });
    this.meta.updateTag({ property: 'og:image:width', content: '1200' });
    this.meta.updateTag({ property: 'og:image:height', content: '630' });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary_large_image' });
  }

  /** The one from the prerendered page if there is one, so a page never has two. */
  private canonical(): HTMLLinkElement {
    const known = this.document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (known) return known;
    const link = this.document.createElement('link');
    link.rel = 'canonical';
    // Not append(): the DOM the build renders with does not have it
    this.document.head.appendChild(link);
    return link;
  }
}

function pageMeta(route: ActivatedRouteSnapshot): PageMeta | undefined {
  let deepest = route;
  while (deepest.firstChild) deepest = deepest.firstChild;
  return deepest.data['meta'] as PageMeta | undefined;
}
