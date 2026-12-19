import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { LanguageStore, OfflineStore, offlinePanelEvents } from '@jost/learn/state';
import { OfflinePanelComponent } from '@jost/learn/ui';
import { BrowsePageComponent } from '../browse-page/browse-page.component';
import { ListenPageComponent } from '../listen-page/listen-page.component';

/**
 * The start page: the cards without rating, gone through in one of two ways
 * (ADR 0016). Flip guesses a card and shows its answer; Listen hears a card
 * and picks its meaning among four. The way is in the address (?mode=listen),
 * so a reload or a bookmark keeps it; switching keeps the labels. Below
 * them, the chosen language's cards can be saved for offline use (ADR 0018).
 */
@Component({
  selector: 'jost-cards-page',
  imports: [RouterLink, BrowsePageComponent, ListenPageComponent, OfflinePanelComponent],
  templateUrl: './cards-page.component.html',
  styleUrl: './cards-page.component.scss',
  // The page inside takes the keys pressed on the ways too (isPageKey)
  host: { 'data-key-scope': '' },
})
export class CardsPageComponent {
  /** From the address (withComponentInputBinding); anything but "listen" flips. */
  readonly mode = input<string>();
  protected readonly listening = computed(() => this.mode() === 'listen');

  protected readonly language = inject(LanguageStore);
  protected readonly offline = inject(OfflineStore);
  protected readonly dispatchOffline = injectDispatch(offlinePanelEvents);
}
