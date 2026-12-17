import Fastify from 'fastify';
import fp from 'fastify-plugin';
import type { Sql } from 'postgres';
import sensible from './sensible';
import authz, { authorize, trackRoutes } from './authz';

/**
 * The PEP's startup check, without a database: the PDP only builds SQL when
 * asked, and nothing here asks.
 */
/** Not async: a Fastify instance is thenable, and awaiting it would start it. */
function appWith(routes: (app: ReturnType<typeof Fastify>) => void): ReturnType<typeof Fastify> {
  const app = Fastify();
  app.register(sensible);
  app.register(fp(async f => void f.decorate('sql', {} as Sql), { name: 'db' }));
  app.register(fp(async f => void f.decorate('requireSameOrigin', async () => undefined), { name: 'auth' }));
  app.register(authz);
  app.register(async scope => {
    routes(scope);
  });
  return app;
}

describe('authz plugin (ADR 0012)', () => {
  it('refuses to start with a route that declares neither authorize nor public', async () => {
    const app = appWith(scope => {
      scope.get('/open', { config: { public: true } }, async () => 'ok');
      scope.get('/forgotten', async () => 'oops');
    });
    await expect(app.ready()).rejects.toThrow(/GET,HEAD \/forgotten|GET \/forgotten/);
  });

  it('refuses a route that declares both', async () => {
    const app = appWith(scope => {
      scope.get('/both', { config: { public: true, authorize: authorize('site', 'can_create_trip', 'jost') } }, async () => 'ok');
    });
    await expect(app.ready()).rejects.toThrow(/\/both/);
  });

  it('refuses an action the resource type does not have', async () => {
    const app = appWith(scope => {
      scope.get('/wrong', { config: { authorize: authorize('app', 'can_edit' as never, 'playground') } }, async () => 'ok');
    });
    await expect(app.ready()).rejects.toThrow(/can_edit is not an action of app/);
  });

  it('starts when every route declares one', async () => {
    const app = appWith(scope => {
      scope.get('/open', { config: { public: true } }, async () => 'ok');
      scope.put('/trips/:id', { config: { authorize: authorize('trip', 'can_edit', { param: 'id' }) } }, async () => 'ok');
    });
    await app.ready();
    expect(app.authorizedRoutes.map(route => `${route.method} ${route.url}`)).toEqual(['PUT /trips/:id']);
    await app.close();
  });
});

describe('authz plugin with every route tracked (ADR 0012)', () => {
  it('refuses to start when a plugin added an authorized route before authz was loaded', async () => {
    const app = Fastify();
    trackRoutes(app);
    app.register(sensible);
    app.register(fp(async f => void f.decorate('sql', {} as Sql), { name: 'db' }));
    app.register(fp(async f => void f.decorate('requireSameOrigin', async () => undefined), { name: 'auth' }));
    // Not encapsulated and loaded first, as autoload may do for a plugin without dependencies
    app.register(fp(async f => void f.get('/early', { config: { authorize: authorize('site', 'can_create_trip', 'jost') } }, async () => 'ok')));
    app.register(authz);
    await expect(app.ready()).rejects.toThrow(/before the authz plugin.*\/early/);
  });

  it('refuses a param the route does not have', async () => {
    const app = appWith(scope => {
      scope.put('/trips/:id', { config: { authorize: authorize('trip', 'can_edit', { param: 'tripId' }) } }, async () => 'ok');
    });
    await expect(app.ready()).rejects.toThrow(/:tripId, which the route does not have/);
  });
});
