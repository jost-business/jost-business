import { Component, inject } from '@angular/core';
import { injectDispatch } from '@ngrx/signals/events';
import type { LearnLanguage } from '@jost/models';
import { LanguageStore, OfflineStore, offlinePanelEvents, settingsPageEvents } from '@jost/learn/state';
import { LanguageChoiceComponent, OfflinePanelComponent } from '@jost/learn/ui';

/**
 * The account's settings for learning: the languages it learns, chosen by
 * the account itself (ADR 0019), and the languages saved on this device for
 * learning without a connection (ADR 0018). The switch on every learn page
 * chooses among the languages learned here.
 */
@Component({
  selector: 'jost-settings-page',
  imports: [LanguageChoiceComponent, OfflinePanelComponent],
  templateUrl: './settings-page.component.html',
  styleUrl: './settings-page.component.scss',
})
export class SettingsPageComponent {
  protected readonly language = inject(LanguageStore);
  protected readonly offline = inject(OfflineStore);
  protected readonly dispatch = injectDispatch(settingsPageEvents);
  protected readonly dispatchOffline = injectDispatch(offlinePanelEvents);

  constructor() {
    this.dispatch.opened();
  }

  protected savedOf(language: LearnLanguage) {
    return this.offline.saved().find(set => set.language === language);
  }

  protected savingOf(language: LearnLanguage) {
    const saving = this.offline.saving();
    return saving?.language === language ? saving : null;
  }

  protected errorOf(language: LearnLanguage): string | null {
    const error = this.offline.error();
    return error?.language === language ? error.message : null;
  }
}
