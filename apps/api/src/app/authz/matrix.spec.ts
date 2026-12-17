import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { AUTHZ_ACTIONS, type ResourceType } from '@jost/models';
import { createTestApp, type TestApp } from '../../test/test-app';
import { type AuthorizedRoute, FORBIDDEN_MESSAGE, NOT_FOUND_MESSAGE } from '../plugins/authz';
import { EVERYONE, FIXTURES, MATRIX, MATRIX_END, MATRIX_START, matrixMarkdown, type Who } from './matrix';

const ADR = join(import.meta.dirname, '../../../../../docs/adr/0012-authorization-as-relations-with-an-authzen-pdp.md');

describe('permission matrix (ADR 0012)', () => {
  let test: TestApp;
  const cookies = {} as Record<Who, string | undefined>;
  const subjects = {} as Record<Who, string | undefined>;

  beforeAll(async () => {
    test = await createTestApp();
    const user = await test.login();
    const admin = await test.login({ admin: true });
    cookies.user = user.cookie;
    cookies.admin = admin.cookie;
    subjects.user = user.userId;
    subjects.admin = admin.userId;
    await test.app.sql`
      INSERT INTO trips (id, destination, starts_at, ends_at, route_map) VALUES
        (${FIXTURES.trip}, 'Nowhere', '2030-01-01', '2030-01-02', NULL),
        (${FIXTURES.tripWithRouteMap}, 'Somewhere', '2030-02-01', '2030-02-02', 'route-map.webp')
    `;
  });

  afterAll(() => test?.close());

  /** What the PDP answers this caller; visitors are never asked. */
  async function decision(who: Who, action: string, resource: { type: string; id: string }): Promise<boolean> {
    const id = subjects[who];
    if (!id) return false;
    const answer = await test.app.pdp.evaluate({ subject: { type: 'user', id }, action: { name: action } as never, resource: resource as never });
    return answer.decision;
  }

  it('has a row for every action of every resource type', () => {
    const missing = (Object.entries(AUTHZ_ACTIONS) as [ResourceType, readonly string[]][]).flatMap(([type, actions]) =>
      actions.filter(action => !MATRIX.some(row => row.resource.type === type && row.action === action)).map(action => `${type}#${action}`),
    );
    expect(missing).toEqual([]);
  });

  it.each(MATRIX)('PDP: $useCase', async row => {
    for (const who of EVERYONE) {
      expect({ who, decision: await decision(who, row.action, row.resource) }).toEqual({ who, decision: row.allowed.includes(who) });
    }
  });

  it('answers no for an object that does not exist, even to an admin', async () => {
    expect(await decision('admin', 'can_edit', { type: 'trip', id: 'no-such-trip' })).toBe(false);
    expect(await decision('admin', 'can_view', { type: 'app', id: 'no-such-app' })).toBe(false);
    expect(await decision('admin', 'can_view', { type: 'nothing', id: 'x' })).toBe(false);
    expect(await decision('admin', 'can_fly', { type: 'trip', id: FIXTURES.trip })).toBe(false);
  });

  it('every authorized route has its permission in the matrix', () => {
    const uncovered = test.app.authorizedRoutes.filter(
      route => !actionsOf(route).some(action => MATRIX.some(row => row.resource.type === route.authorize.type && row.action === action)),
    );
    expect(uncovered.map(route => `${route.method} ${route.url}`)).toEqual([]);
  });

  it('every authorized route enforces its decision for every caller', async () => {
    expect(test.app.authorizedRoutes.length).toBeGreaterThan(20);
    for (const route of test.app.authorizedRoutes) {
      const resource = { type: route.authorize.type, id: resourceId(route) };
      const url = urlOf(route);
      for (const who of EVERYONE) {
        const allowed = (await Promise.all(actionsOf(route).map(action => decision(who, action, resource)))).some(Boolean);
        const headers = cookies[who] ? { cookie: cookies[who] } : {};
        const response = await test.app.inject({ method: route.method as 'GET', url, headers });
        const expected = who === 'visitor' ? 401 : allowed ? 'passes' : (await decision(who, 'can_view', resource)) ? 403 : 404;
        const where = `${route.method} ${route.url}`;
        expect({ where, who, outcome: outcomeOf(response) }).toEqual({ where, who, outcome: expected });
        // Fastify adds a HEAD route for every GET: it must answer the same
        if (route.method === 'GET') {
          const head = await test.app.inject({ method: 'HEAD', url, headers });
          expect({ where: `HEAD ${route.url}`, who, status: head.statusCode }).toEqual({ where: `HEAD ${route.url}`, who, status: response.statusCode });
        }
      }
    }
  });

  it('refuses an id nothing could have without asking the database', async () => {
    const response = await test.app.inject({ method: 'PUT', url: '/trips/%00', headers: { cookie: cookies.admin as string }, payload: {} });
    expect(response.statusCode).toBe(404);
  });

  it('filters a list in SQL by the same rules', async () => {
    const { sql, pdp } = test.app;
    const ids = async (who: Who, action: 'can_view' | 'can_edit' | 'can_add_route_map') => {
      const subject = subjects[who] ? { type: 'user' as const, id: subjects[who] as string } : null;
      const rows = await sql<{ id: string }[]>`
        SELECT t.id FROM trips t WHERE t.id LIKE 'matrix-%' AND ${pdp.filter(subject, action, 'trip', sql`t.id`)} ORDER BY t.id
      `;
      return rows.map(row => row.id);
    };
    expect(await ids('admin', 'can_edit')).toEqual([FIXTURES.trip, FIXTURES.tripWithRouteMap]);
    expect(await ids('admin', 'can_add_route_map')).toEqual([FIXTURES.trip]);
    expect(await ids('user', 'can_view')).toEqual([FIXTURES.trip, FIXTURES.tripWithRouteMap]);
    expect(await ids('user', 'can_edit')).toEqual([]);
    expect(await ids('visitor', 'can_view')).toEqual([]);
  });

  // UPDATE_AUTHZ_MATRIX=1 npx nx test api writes the table instead, like updating a snapshot
  it('the table in ADR 0012 is the one generated from the matrix', async () => {
    const adr = await readFile(ADR, 'utf8');
    const start = adr.indexOf(MATRIX_START);
    const end = adr.indexOf(MATRIX_END);
    expect(start, 'ADR 0012 has the matrix markers').toBeGreaterThan(-1);
    if (process.env['UPDATE_AUTHZ_MATRIX']) {
      const updated = adr.slice(0, start) + matrixMarkdown() + adr.slice(end + MATRIX_END.length);
      await writeFile(ADR, await format(updated, { ...(await resolveConfig(ADR)), filepath: ADR }));
      return;
    }
    // Prettier pads the cells; compare the content
    expect(normalize(adr.slice(start, end + MATRIX_END.length)), 'run UPDATE_AUTHZ_MATRIX=1 npx nx test api').toBe(normalize(matrixMarkdown()));
  });
});

/**
 * 401, the PEP's refusals as their status, or 'passes' when the request got
 * past the PEP: a handler's own answer, also a 400 or its own 404. A 500 is
 * never a pass.
 */
function outcomeOf(response: { statusCode: number; body: string }): number | 'passes' {
  const { statusCode } = response;
  if (statusCode === 401 || statusCode >= 500) return statusCode;
  if (statusCode === 403 || statusCode === 404) {
    const message = (() => {
      try {
        return (JSON.parse(response.body) as { message?: string }).message;
      } catch {
        return undefined;
      }
    })();
    if (message === FORBIDDEN_MESSAGE || message === NOT_FOUND_MESSAGE) return statusCode;
  }
  return 'passes';
}

function actionsOf(route: AuthorizedRoute): string[] {
  return [route.authorize.action].flat();
}

function resourceId(route: AuthorizedRoute): string {
  const { id, type } = route.authorize;
  if (typeof id === 'string') return id;
  return type === 'trip' ? FIXTURES.trip : randomUUID();
}

/** The route's URL with its resource and some harmless values for the other params. */
function urlOf(route: AuthorizedRoute): string {
  const { id } = route.authorize;
  return route.url.replace(/:(\w+)/g, (_, name: string) => {
    if (typeof id !== 'string' && id.param === name) return resourceId(route);
    return name === 'name' ? 'none.webp' : randomUUID();
  });
}

function normalize(markdown: string): string {
  return (
    markdown
      .split('\n')
      .map(line => line.trim().replace(/\s*\|\s*/g, '|'))
      // The separator row: Prettier writes as many dashes as the column is wide
      .map(line => (/^\|[|:-]+\|$/.test(line) ? line.replace(/:?-+:?/g, cell => (cell.startsWith(':') ? ':-:' : '---')) : line))
      .filter(Boolean)
      .join('\n')
  );
}
