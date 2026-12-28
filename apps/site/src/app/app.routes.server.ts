import { RenderMode, type ServerRoute } from '@angular/ssr';

/** Every page is known when the site is built, so every page is prerendered. */
export const serverRoutes: ServerRoute[] = [{ path: '**', renderMode: RenderMode.Prerender }];
