import { Component, type ElementRef, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { PROFILE } from '@jost/site/content';
import { SITE_ROUTES } from '@jost/site/feature';
import { filter, skip } from 'rxjs';

const PAGES = new Set(SITE_ROUTES.map(route => `/${route.path}`));

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  // The site header is another app and lies outside this one (index.html)
  host: { '(document:click)': 'openFromHeader($event)' },
  template: `
    <main #main tabindex="-1">
      <router-outlet />
    </main>
    <!-- The header needs its script; these links are in the HTML for everyone -->
    <footer>
      <nav aria-label="Pages">
        <a routerLink="/">Home</a>
        <a routerLink="/products">Products</a>
        <a routerLink="/about">About</a>
        @if (linkedIn) {
          <a [href]="linkedIn" rel="me noopener">LinkedIn</a>
        }
      </nav>
    </footer>
  `,
  styleUrl: './app.scss',
})
export class App {
  protected readonly linkedIn = PROFILE.linkedIn;

  private readonly router = inject(Router);
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');

  constructor() {
    // A new page without a page load: the keyboard and screen readers go to
    // its start, as they would after one. Not on arrival, where they are there.
    this.router.events
      .pipe(
        filter(event => event instanceof NavigationEnd),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.main().nativeElement.focus({ preventScroll: true }));
  }

  /**
   * Links in the header are plain ones, since it runs in every app. Those to
   * pages of this app open here without loading the site anew.
   */
  protected openFromHeader(event: MouseEvent): void {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.('jost-header a[href]');
    const address = link?.getAttribute('href');
    if (!address || !PAGES.has(address)) return;
    event.preventDefault();
    void this.router.navigateByUrl(address);
  }
}
