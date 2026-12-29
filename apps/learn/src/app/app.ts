import { afterRenderEffect, Component, computed, CUSTOM_ELEMENTS_SCHEMA, DOCUMENT, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { type ActivatedRouteSnapshot, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { injectDispatch } from '@ngrx/signals/events';
import { AppUpdateStore, LanguageStore, languageSwitchEvents, OfflineStore } from '@jost/learn/state';
import { LanguageSwitchComponent } from '@jost/learn/ui';
import { UpdateNoticeComponent, updateNoticeEvents } from '@jost/shared';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, DatePipe, LanguageSwitchComponent, UpdateNoticeComponent],
  // <jost-header> is defined by the header app at runtime, not known to this build
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly update = inject(AppUpdateStore);
  protected readonly dispatch = injectDispatch(updateNoticeEvents);
  protected readonly language = inject(LanguageStore);
  protected readonly dispatchLanguage = injectDispatch(languageSwitchEvents);
  // Made here, so it hears the connection come and go on every page
  protected readonly offline = inject(OfflineStore);

  /** The page shown, as far down as routes go: its data says whether the switch belongs above it. */
  private readonly router = inject(Router);
  private readonly page = toSignal(
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      map(() => deepest(this.router.routerState.snapshot.root)),
    ),
  );
  protected readonly showsSwitch = computed(() => this.language.showsSwitch() && this.page()?.data['languageSwitch'] !== false);

  constructor() {
    // The scene behind the pages is the chosen language's (styles.scss)
    const body = inject(DOCUMENT).body;
    afterRenderEffect(() => {
      const chosen = this.language.chosen();
      if (chosen) body.dataset['language'] = chosen;
      else delete body.dataset['language'];
    });
  }
}

function deepest(route: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  return route.firstChild ? deepest(route.firstChild) : route;
}
