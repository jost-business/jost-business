import { afterRenderEffect, Component, CUSTOM_ELEMENTS_SCHEMA, DOCUMENT, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { AppUpdateStore, LanguageStore, languageSwitchEvents, OfflineStore, updateNoticeEvents } from '@jost/learn/state';
import { LanguageSwitchComponent, UpdateNoticeComponent } from '@jost/learn/ui';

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
