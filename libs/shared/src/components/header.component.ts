import { Component, DOCUMENT, DestroyRef, ElementRef, afterNextRender, computed, inject } from '@angular/core';
import { BreakpointObserver, BreakpointState } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { HeaderDesktopComponent } from './header-desktop/header-desktop.component';
import { HeaderMobileComponent } from './header-mobile/header-mobile.component';
import { AuthStore } from '../state/auth.store';

@Component({
  selector: 'jost-header',
  imports: [HeaderDesktopComponent, HeaderMobileComponent],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss',
})
export class HeaderComponent {
  private breakpointObserver = inject(BreakpointObserver);

  private isHandset = toSignal(this.breakpointObserver.observe(['(max-width: 767.98px)']).pipe(map((result: BreakpointState) => result.matches)), {
    initialValue: false,
  });

  isMobile = computed(() => this.isHandset());

  protected readonly auth = inject(AuthStore);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const root = inject(DOCUMENT).documentElement;
    const destroyRef = inject(DestroyRef);

    // The header sticks to the top, so the page needs its height to keep
    // things clear of it (sticky headings, scroll-padding for focus). It
    // changes with the layout (desktop/mobile, notch, font size), hence an
    // observer rather than a fixed number in the theme.
    afterNextRender(() => {
      const observer = new ResizeObserver(([entry]) => {
        root.style.setProperty('--jost-header-height', `${entry.borderBoxSize[0].blockSize}px`);
      });
      observer.observe(host);
      destroyRef.onDestroy(() => {
        observer.disconnect();
        root.style.removeProperty('--jost-header-height');
      });
    });
  }
}
