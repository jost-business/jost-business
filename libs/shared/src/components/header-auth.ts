import { computed, Directive, inject, type Signal } from '@angular/core';
import { LEARN_LANGUAGE_CODES } from '@jost/models';
import { AccessStore } from '../state/access.store';
import { AuthStore } from '../state/auth.store';
import { loginHref } from '../state/login-page';

export interface LearnLink {
  href: string;
  label: string;
}

/**
 * What the desktop and the mobile header share about the login: the state,
 * and logging in and out from any page of any app.
 */
@Directive()
export abstract class HeaderAuth {
  protected readonly auth = inject(AuthStore);
  private readonly access = inject(AccessStore);

  // Menu entries an account may not use are not listed at all (ADR 0012)
  protected readonly canOpenPlayground = this.access.can('can_view', { type: 'app', id: 'playground' });
  protected readonly canOpenAdmin = this.access.can('can_view', { type: 'app', id: 'admin' });
  /** Whether an admin gave the account the Meals app (ADR 0021). */
  protected readonly canOpenMeals = this.access.can('can_view', { type: 'app', id: 'meals' });
  private readonly anySetView = this.anySet('can_view');
  /** Whether the account learns or edits any language set (ADR 0013). */
  protected readonly canLearn = computed(() => this.anySetView() === true);
  private readonly anySetCapture = this.anySet('can_capture');
  /** Whether the account has Learn SRS in any of its sets: the admin grants it per set (ADR 0017). */
  private readonly anySetSrs = this.anySet('can_learn');
  protected readonly canCapture = computed(() => this.anySetCapture() === true);
  /** Whether the account speaks a set: it records the set's word wishes (ADR 0014). */
  private readonly anySetRecord = this.anySet('can_record');
  /** Whether the account may ask for words in a set: it learns or edits one (ADR 0014). */
  private readonly anySetWish = this.anySet('can_wish');

  /**
   * The Learn menu: the learning pages for learners (Learn SRS where the
   * admin granted it), Capture for editors, Wishes for learners, Record for
   * speakers (ADR 0014). Empty for an account that does none of it.
   */
  protected readonly learnLinks = computed<LearnLink[]>(() => {
    const learns = this.canLearn();
    return [
      ...(learns ? [{ href: '/learn/', label: 'Cards' }] : []),
      ...(learns && this.anySetSrs() === true ? [{ href: '/learn/srs', label: 'Learn SRS' }] : []),
      ...(this.canCapture() ? [{ href: '/learn/capture', label: 'Capture' }] : []),
      ...(learns ? [{ href: '/learn/words', label: 'Words' }] : []),
      ...(this.anySetWish() === true ? [{ href: '/learn/wishes', label: 'Wishes' }] : []),
      ...(this.anySetRecord() === true ? [{ href: '/learn/record', label: 'Record' }] : []),
    ];
  });

  /** Meals' number in the desktop menu: after the public pages, Travel, and Playground and Learn when they are listed. */
  protected readonly mealsNumber = computed(() => this.number(4 + Number(this.canOpenPlayground()) + Number(this.learnLinks().length > 0)));
  /** Admin comes last: after Meals too, when it is listed. */
  protected readonly adminNumber = computed(() => this.number(Number(this.mealsNumber()) - 1 + Number(this.canOpenMeals())));

  /** Two digits, as the desktop menu numbers its entries. */
  protected number(index: number): string {
    return String(index + 1).padStart(2, '0');
  }

  /** Yes if any set says yes, no once all say no, undefined until then. */
  private anySet(action: 'can_view' | 'can_capture' | 'can_learn' | 'can_wish' | 'can_record'): Signal<boolean | undefined> {
    const answers = LEARN_LANGUAGE_CODES.map(id => this.access.decision(action, { type: 'set', id }));
    return computed(() => {
      const known = answers.map(answer => answer());
      if (known.includes(true)) return true;
      return known.includes(undefined) ? undefined : false;
    });
  }

  /**
   * Opens the login page and remembers the current page. Read on click, not
   * when rendering: the app around the header changes the URL on its own.
   */
  protected logIn(event: MouseEvent): void {
    // Let the browser handle Ctrl/Cmd-click and middle-click (new tab)
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const { pathname, search } = window.location;
    window.location.assign(loginHref(pathname + search));
  }

  protected logOut(): void {
    // Without a connection the store says so (loggedOutOffline); other failures leave the session as it was
    this.auth.logout().subscribe({ error: () => undefined });
  }
}
