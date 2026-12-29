import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';

/** Called with each event an account's open tabs should get. */
export type AccessListener = (event: AccessEvent) => void;

/**
 * What changed for an account. `access-changed`: its roles, sets or login
 * changed, so the browser drops the decisions it cached and asks again
 * (ADR 0012); the API itself decides afresh on every request anyway.
 * `wishes-changed`: a word wish of a set it learns or speaks was made,
 * withdrawn or recorded (ADR 0014), so its lists load again. `meals-changed`:
 * one of its meals was added, estimated, confirmed or deleted (ADR 0021).
 */
export type AccessEvent = 'access-changed' | 'wishes-changed' | 'meals-changed';

export interface AccessEvents {
  /** Listens for one account's events; call the returned function to stop. */
  subscribe(userId: string, listener: AccessListener): () => void;
  /** Tells every open stream of these accounts. */
  notify(userIds: readonly string[], event?: AccessEvent): void;
  /** Open streams of an account, for tests and logs. */
  listeners(userId: string): number;
}

declare module 'fastify' {
  interface FastifyInstance {
    accessEvents: AccessEvents;
  }
}

/**
 * Who has a stream open, in this process's memory. Enough for the one API
 * process this site runs; with several instances a change made in one must
 * reach streams held by another, through Postgres LISTEN/NOTIFY (ADR 0012).
 */
export function createAccessEvents(): AccessEvents {
  const byUser = new Map<string, Set<AccessListener>>();
  return {
    subscribe(userId, listener) {
      const listeners = byUser.get(userId) ?? new Set<AccessListener>();
      listeners.add(listener);
      byUser.set(userId, listeners);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && byUser.get(userId) === listeners) byUser.delete(userId);
      };
    },
    notify(userIds, event = 'access-changed') {
      for (const userId of new Set(userIds)) {
        // A copy: a listener may unsubscribe while being told
        for (const listener of [...(byUser.get(userId) ?? [])]) listener(event);
      }
    },
    listeners(userId) {
      return byUser.get(userId)?.size ?? 0;
    },
  };
}

export default fp(
  async function (fastify: FastifyInstance) {
    fastify.decorate('accessEvents', createAccessEvents());
  },
  { name: 'access-events' },
);
