import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { AUTHZ_ACTIONS, type ResourceType } from '@jost/models';
import { createTestApp, type TestApp } from '../../test/test-app';
import { ACCESS_EVENTS_URL } from '../routes/access';
import { type AuthorizedRoute, FORBIDDEN_MESSAGE, NOT_FOUND_MESSAGE } from '../plugins/authz';
import { EVERYONE, FIXTURES, MATRIX, MATRIX_END, MATRIX_START, matrixMarkdown, type Who } from './matrix';

const ADR = join(import.meta.dirname, '../../../../../docs/adr/0012-authorization-as-relations-with-an-authzen-pdp.md');

describe('permission matrix (ADR 0012)', () => {
  let test: TestApp;
  const cookies = {} as Record<Who, string | undefined>;
  const subjects = {} as Record<Who, string | undefined>;

  beforeAll(async () => {
    test = await createTestApp();
    for (const [who, options] of [
      ['user', { sets: ['german'] }],
      ['learner', { sets: ['darija'], srs: [] }],
      ['srsLearner', { sets: ['darija'] }],
      ['speaker', { speaks: ['darija'] }],
      ['eater', { meals: true }],
      ['admin', { admin: true }],
    ] as const) {
      const account = await test.login(options);
      cookies[who] = account.cookie;
      subjects[who] = account.userId;
    }
    await seedLearn();
    await test.app.sql`
      INSERT INTO trips (id, destination, starts_at, ends_at, route_map) VALUES
        (${FIXTURES.trip}, 'Nowhere', '2030-01-01', '2030-01-02', NULL),
        (${FIXTURES.tripWithRouteMap}, 'Somewhere', '2030-02-01', '2030-02-02', 'route-map.webp')
    `;
  });

  afterAll(() => test?.close());

  /** The Darija recording and card the learn rows ask about, the account the admin rows act on, and who learns Darija; again before each route, which may change them. */
  async function seedLearn() {
    // Joining a set (ADR 0019) changes what a caller may do: back to how they started
    await test.app.sql`
      DELETE FROM learn_set_members
      WHERE language = 'darija' AND user_id = ANY(${[subjects.user, subjects.speaker, subjects.eater, subjects.admin] as string[]}::uuid[])
    `;
    await test.app.sql`
      INSERT INTO users (id, email, name, password_hash) VALUES (${FIXTURES.user}, 'matrix@test', 'Matrix', 'x')
      ON CONFLICT (id) DO UPDATE SET disabled_at = NULL
    `;
    await test.app.sql`
      INSERT INTO learn_sources (id, language, audio_file, duration_ms)
      VALUES (${FIXTURES.source}, 'darija', 'matrix-source.m4a', 4000) ON CONFLICT DO NOTHING
    `;
    await test.app.sql`
      INSERT INTO learn_cards (id, language, front, back, source_id, start_ms, end_ms, clip_file)
      VALUES (${FIXTURES.card}, 'darija', 'wakha', 'okay', ${FIXTURES.source}, 0, 1000, 'matrix-card.m4a') ON CONFLICT DO NOTHING
    `;
    await test.app.sql`
      INSERT INTO learn_word_wishes (id, language, meaning, wished_by)
      VALUES (${FIXTURES.wish}, 'darija', 'matrix', ${subjects.learner as string}) ON CONFLICT DO NOTHING
    `;
    await test.app.sql`
      INSERT INTO meals (id, owner_id, eaten_at, eaten_on, photo_file)
      VALUES (${FIXTURES.meal}, ${subjects.eater as string}, now(), current_date, 'matrix-meal.webp') ON CONFLICT DO NOTHING
    `;
  }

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
    expect(await decision('admin', 'can_edit', { type: 'card', id: 'not-a-uuid' })).toBe(false);
    expect(await decision('learner', 'can_view', { type: 'card', id: '00000000-0000-4000-8000-000000000000' })).toBe(false);
    expect(await decision('admin', 'can_capture', { type: 'set', id: 'klingon' })).toBe(false);
  });

  it('every authorized route has its permission in the matrix', () => {
    const uncovered = test.app.authorizedRoutes.filter(
      route => !actionsOf(route).some(action => MATRIX.some(row => row.resource.type === route.authorize.type && row.action === action)),
    );
    expect(uncovered.map(route => `${route.method} ${route.url}`)).toEqual([]);
  });

  it('every authorized route enforces its decision for every caller', async () => {
    expect(test.app.authorizedRoutes.length).toBeGreaterThan(20);
    // The event stream never ends while the session lasts; access.spec checks it over HTTP
    for (const route of test.app.authorizedRoutes.filter(route => route.url !== ACCESS_EVENTS_URL)) {
      await seedLearn();
      const url = urlOf(route);
      const resource = { type: route.authorize.type, id: resourceId(route) };
      for (const who of EVERYONE) {
        const allowed = (await Promise.all(actionsOf(route).map(action => decision(who, action, resource)))).some(Boolean);
        const headers = cookies[who] ? { cookie: cookies[who] } : {};
        const response = await test.app.inject({ method: route.method as 'GET', url, headers });
        const visible = await decision(who, 'can_view', resource);
        const expected = who === 'visitor' ? 401 : allowed ? 'passes' : visible ? 403 : 404;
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

    await seedLearn();
    const cards = async (who: Who, action: 'can_view' | 'can_learn' | 'can_edit') => {
      const subject = subjects[who] ? { type: 'user' as const, id: subjects[who] as string } : null;
      return (await sql`SELECT c.id FROM learn_cards c WHERE ${pdp.filter(subject, action, 'card', sql`c.id`)}`).map(row => row['id']);
    };
    expect(await cards('srsLearner', 'can_learn')).toEqual([FIXTURES.card]);
    expect(await cards('learner', 'can_learn')).toEqual([]);
    expect(await cards('learner', 'can_view')).toEqual([FIXTURES.card]);
    expect(await cards('admin', 'can_learn')).toEqual([]);
    expect(await cards('admin', 'can_edit')).toEqual([FIXTURES.card]);
    expect(await cards('user', 'can_view')).toEqual([]);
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
  if (type === 'trip') return FIXTURES.trip;
  if (type === 'card') return FIXTURES.card;
  if (type === 'source') return FIXTURES.source;
  if (type === 'user') return FIXTURES.user;
  if (type === 'wish') return FIXTURES.wish;
  if (type === 'meal') return FIXTURES.meal;
  if (type === 'set') return 'darija';
  return randomUUID();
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
