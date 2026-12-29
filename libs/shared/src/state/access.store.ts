import { computed, effect, inject, type Signal, untracked } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';
import { catchError, defer, exhaustMap, filter, map, type Observable, of, pipe, switchMap, take, tap } from 'rxjs';
import type { ActionOf, EvaluationsRequest, EvaluationsResponse, Resource, ResourceType } from '@jost/models';
import { API_BASE_URL } from '../services/api';
import { ACCOUNT_EVENTS, AFTER_ACCESS_CHANGED, type AccountEvent } from './access-events';
import { AuthStore } from './auth.store';
import { BYPASS_SERVICE_WORKER, deviceMemory, isOffline } from './device-memory';

/** One question as a key: `can_view app:playground`. */
type Question = string;

/** The answers and whose they are: answers for another account count for nothing. */
interface Answered {
  account: string | undefined;
  decisions: Record<Question, boolean>;
}

/** The API takes at most 50 evaluations at once. */
const BATCH = 50;

const keyOf = (action: string, resource: Resource): Question => `${action} ${resource.type}:${resource.id}`;

function asEvaluation(key: Question): EvaluationsRequest['evaluations'][number] {
  const [name, object] = key.split(' ');
  const colon = object.indexOf(':');
  return { action: { name: name as never }, resource: { type: object.slice(0, colon) as ResourceType, id: object.slice(colon + 1) } };
}

/**
 * What the logged-in account may do, for showing only what it can use
 * (ADR 0012). The answers come from the API's PDP
 * (POST /access/v1/evaluations, AuthZEN): no rule is repeated here, and the
 * API enforces the same decisions whatever a page shows.
 *
 * Components ask with `can(action, resource)`. Questions asked in the same
 * moment go to the API in one batch; each question is asked once per account,
 * and another account asks everything again. Until an answer is there it is
 * no; an answer that does not come (refused) is no as well. Without a
 * connection, the answers the API gave this account on this device count
 * (ADR 0018).
 *
 * While an account is logged in, the API tells this tab when its access
 * changed (an admin gave it a set, took a role, deactivated it): the store
 * checks the session again, forgets its answers and asks them anew, and the
 * route guards of the page shown decide again, so a page it may no longer
 * see is left (for the login page, when the session has ended).
 */
export const AccessStore = signalStore(
  { providedIn: 'root' },

  withState({
    _asked: [] as Question[],
    _answered: { account: undefined, decisions: {} } as Answered,
  }),

  withProps(() => ({
    _auth: inject(AuthStore),
    _http: inject(HttpClient),
    _apiBaseUrl: inject(API_BASE_URL),
    _events: inject(ACCOUNT_EVENTS),
    _afterAccessChanged: inject(AFTER_ACCESS_CHANGED),
  })),

  withProps(store => {
    /** The answer, or undefined while it is not known yet. */
    const decide = (key: Question): boolean | undefined => {
      if (!store._auth.isResolved()) return undefined;
      const account = store._auth.user()?.id;
      // Visitors may do nothing that needs a decision
      if (!account) return false;
      const answered = store._answered();
      return answered.account === account ? answered.decisions[key] : undefined;
    };
    return {
      _decide: decide,
      /** Fires whenever an answer or the session changes; made once, not per guard. */
      _changes$: toObservable(computed(() => ({ answered: store._answered(), user: store._auth.user(), resolved: store._auth.isResolved() }))),
    };
  }),

  withMethods(store => {
    const add = (key: Question): void => {
      const asked = store._asked();
      if (!asked.includes(key)) patchState(store, { _asked: [...asked, key] });
    };

    /** A signal of the key; the question is added whenever the key changes. */
    const ask = <T extends ResourceType>(action: ActionOf<T>, resource: Resource<T> | (() => Resource<T> | undefined)): Signal<Question | undefined> => {
      const current = typeof resource === 'function' ? resource : () => resource;
      const key = computed(() => {
        const object = current();
        return object ? keyOf(action, object) : undefined;
      });
      effect(() => {
        const wanted = key();
        if (wanted) untracked(() => add(wanted));
      });
      return key;
    };

    /**
     * Whether the account may do `action` on `resource`: true, false, or
     * undefined while the answer is on its way. Call it in an injection
     * context (a field of a component); a resource given as a function may
     * change, as the trip a page shows does.
     */
    const decision = <T extends ResourceType>(action: ActionOf<T>, resource: Resource<T> | (() => Resource<T> | undefined)): Signal<boolean | undefined> => {
      const key = ask(action, resource);
      return computed(() => {
        const wanted = key();
        return wanted ? store._decide(wanted) : false;
      });
    };

    return {
      decision,

      /** Like decision(), but no until the answer is there. */
      can<T extends ResourceType>(action: ActionOf<T>, resource: Resource<T> | (() => Resource<T> | undefined)): Signal<boolean> {
        const answer = decision(action, resource);
        return computed(() => answer() === true);
      },

      /** The answer once it is known, for guards. Asks when subscribed to; completes after the answer. */
      decided<T extends ResourceType>(action: ActionOf<T>, resource: Resource<T>): Observable<boolean> {
        const key = keyOf(action, resource);
        return defer(() => {
          add(key);
          return store._changes$.pipe(
            map(() => store._decide(key)),
            filter((answer): answer is boolean => answer !== undefined),
            take(1),
          );
        });
      },
    };
  }),

  withHooks(store => ({
    onInit() {
      const load = rxMethod<{ account: string | undefined; questions: Question[] }>(
        pipe(
          filter((batch): batch is { account: string; questions: Question[] } => !!batch.account && batch.questions.length > 0),
          // A newer batch includes what an older one still waits for, and replaces it
          switchMap(({ account, questions }) =>
            store._http
              .post<EvaluationsResponse>(
                `${store._apiBaseUrl}/access/v1/evaluations`,
                { evaluations: questions.map(asEvaluation) } satisfies EvaluationsRequest,
                { headers: BYPASS_SERVICE_WORKER },
              )
              .pipe(
                map(({ evaluations }): Answered => ({
                  account,
                  decisions: Object.fromEntries(questions.map((key, index) => [key, evaluations[index]?.decision === true])),
                })),
                tap(({ decisions }) => deviceMemory.rememberAnswers(account, decisions)),
                // No answer is a no: guards waiting for it go on, and nothing is shown.
                // Without a connection, what the API answered this account before counts
                catchError((error: unknown) => {
                  const remembered = isOffline(error) ? deviceMemory.recallAnswers(account) : {};
                  return of<Answered>({ account, decisions: Object.fromEntries(questions.map(key => [key, remembered[key] === true])) });
                }),
              ),
          ),
          tap(({ account, decisions }: Answered) => {
            const answered = store._answered();
            const kept = answered.account === account ? answered.decisions : {};
            patchState(store, { _answered: { account, decisions: { ...kept, ...decisions } } });
          }),
        ),
      );
      const follow = rxMethod<AccountEvent>(
        pipe(
          // Wishes are the learn app's business (ADR 0014)
          filter(event => event !== 'wishes-changed' && event !== 'meals-changed'),
          // Events coming while the session is being checked are covered by that check
          exhaustMap(() => store._auth.recheck()),
          tap(() => {
            patchState(store, { _answered: { account: undefined, decisions: {} } });
            store._afterAccessChanged();
          }),
        ),
      );
      follow(store._events);

      // Only what this account has no answer for yet, at most a batch at a
      // time; the rest follows once those are answered
      load(
        computed(() => {
          const account = store._auth.user()?.id;
          const answered = store._answered();
          const known = answered.account === account ? answered.decisions : {};
          return {
            account,
            questions: store
              ._asked()
              .filter(key => !(key in known))
              .slice(0, BATCH),
          };
        }),
      );
    },
  })),
);
