/** Where the public pages live; link previews and canonical addresses need it in full. */
export const SITE_ORIGIN = 'https://jost.business';

/** What a page says about itself in its head, for search engines and link previews. Its title is the route's. */
export interface PageMeta {
  description: string;
  /** 1200 x 630 px PNG, as not every service reads WebP. Made by `npx nx run site-e2e:previews`. */
  image: string;
}
