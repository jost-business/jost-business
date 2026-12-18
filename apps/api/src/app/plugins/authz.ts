import fp from 'fastify-plugin';
import type { FastifyInstance, FastifyReply, FastifyRequest, onRequestHookHandler, RouteOptions } from 'fastify';
import { type ActionOf, type Decision, type EvaluationRequest, isActionOf, type Resource, type ResourceType, SITE } from '@jost/models';
import { createPdp, type Pdp } from '../authz/pdp';

/**
 * Which object a route acts on: a fixed id or one of the route's params.
 * Always named by the request itself, never by state on the server (like a
 * stored choice), so the same request is decided the same way from any tab.
 */
export type ResourceId = string | { param: string };

/** What a route needs permitted (ADR 0012). Several actions: one of them is enough. */
export interface RouteAuthorization<T extends ResourceType = ResourceType> {
  type: T;
  action: ActionOf<T> | readonly ActionOf<T>[];
  id: ResourceId;
}

/** A route that needs a decision, as the PEP knows it; the matrix test checks every one. */
export interface AuthorizedRoute {
  method: string;
  url: string;
  authorize: RouteAuthorization;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Anyone may call this route, visitors included; it does any checks itself. */
    public?: true;
    /** The decision this route needs: asked before the handler runs. */
    authorize?: RouteAuthorization;
  }
  interface FastifyInstance {
    pdp: Pdp;
    /** Every route of the app, from trackRoutes(); checked when the app is ready. */
    allRoutes?: RouteOptions[];
    /** Every route with `config.authorize`, in the order they were added. */
    authorizedRoutes: AuthorizedRoute[];
  }
}

/** Declares what a route needs: `config: { authorize: authorize('trip', 'can_edit', { param: 'id' }) }`. */
export function authorize<T extends ResourceType>(type: T, action: ActionOf<T> | readonly ActionOf<T>[], id: ResourceId): RouteAuthorization<T> {
  return { type, action, id };
}

/** Site-wide permissions are asked on the one site object. */
export function authorizeOnSite(action: ActionOf<'site'>): RouteAuthorization<'site'> {
  return authorize('site', action, SITE.id);
}

/** What the PEP answers when it refuses; a handler's own 404 says which object is missing. */
export const FORBIDDEN_MESSAGE = 'You may not do this';
export const NOT_FOUND_MESSAGE = 'Not found';

/** Longer than any id here; a longer one, or one with control characters, is refused without asking. */
const MAX_ID_LENGTH = 200;

/**
 * Records every route the app adds. Call it on the root instance before any
 * plugin is registered (app.ts does): routes a plugin adds before the authz
 * plugin is loaded are then still checked when the app gets ready.
 */
export function trackRoutes(fastify: FastifyInstance): void {
  const all: RouteOptions[] = [];
  fastify.decorate('allRoutes', all);
  fastify.addHook('onRoute', route => {
    all.push(route);
  });
}

/**
 * Marks every route added in this (encapsulated) scope as public. For routes
 * a plugin adds without a way to pass config, such as @fastify/static's.
 */
export function markRoutesPublic(scope: FastifyInstance): void {
  scope.addHook('onRoute', route => {
    route.config = { ...route.config, public: true };
  });
}

/**
 * The Policy Enforcement Point (ADR 0012). Every route declares either
 * `config.authorize` or `config.public`, and the API refuses to start
 * otherwise: a new route cannot be forgotten, deny by default.
 *
 * For an authorized route it adds an onRequest hook, which runs before the
 * body is read or validated (params are known by then; the PDP takes them
 * as plain parameters): same-origin check, 401 without a login, then the
 * PDP. No → 403 if the caller may see the object, 404 if not, so the API
 * does not reveal what exists. A refused upload is never streamed in, and a
 * refused caller learns nothing from schema errors.
 */
export default fp(
  async function (fastify: FastifyInstance) {
    const pdp = createPdp(fastify.sql);
    fastify.decorate('pdp', pdp);
    fastify.decorate('authorizedRoutes', [] as AuthorizedRoute[]);

    const routes: RouteOptions[] = [];

    const enforce: onRequestHookHandler = async (request, reply) => {
      await fastify.requireSameOrigin(request, reply);
      if (reply.sent) return;
      if (!request.user) return reply.unauthorized('Login required');

      const authorization = request.routeOptions.config.authorize as RouteAuthorization;
      const resource = resourceOf(authorization, request);
      // Params are not validated yet: an id nothing could have is not worth asking the database
      if (!resource) return deny(reply, false);
      const subject = { type: 'user' as const, id: request.user.id };
      const actions = typeof authorization.action === 'string' ? [authorization.action] : authorization.action;
      const asked = [...actions, 'can_view'].map(name => ({ subject, action: { name }, resource }) as EvaluationRequest);
      // The action(s) and whether the object is visible, in one round trip
      const answers = await pdp.evaluations(asked);
      if (answers.slice(0, -1).some(answer => answer.decision)) return;
      return deny(reply, (answers.at(-1) as Decision).decision);
    };

    fastify.addHook('onRoute', route => {
      routes.push(route);
      const authorization = route.config?.authorize;
      if (!authorization) return;
      for (const action of typeof authorization.action === 'string' ? [authorization.action] : authorization.action) {
        if (!isActionOf(authorization.type, action)) throw new Error(`${methods(route)} ${route.url}: ${action} is not an action of ${authorization.type}`);
      }
      if (typeof authorization.id !== 'string' && !route.url.includes(`:${authorization.id.param}`)) {
        throw new Error(`${methods(route)} ${route.url}: the resource id comes from :${authorization.id.param}, which the route does not have`);
      }
      // Fastify copies a GET route's options into its HEAD route: add the hook once
      route.onRequest = [enforce, ...hooks(route.onRequest).filter(hook => hook !== enforce)];
      if (route.method !== 'HEAD') fastify.authorizedRoutes.push({ method: methods(route), url: route.url, authorize: authorization });
    });

    // Checked once all routes are in, so a scope may still mark its own as public
    fastify.addHook('onReady', async () => {
      const all = fastify.allRoutes ?? routes;
      const list = (found: RouteOptions[]) => found.map(route => `${methods(route)} ${route.url}`).join(', ');
      const undeclared = all.filter(route => !route.config?.authorize === !route.config?.public);
      if (undeclared.length > 0) throw new Error(`Every route needs exactly one of config.authorize or config.public (ADR 0012): ${list(undeclared)}`);
      // Added before this plugin was loaded: declared, but nothing enforces it
      const unenforced = all.filter(route => route.config?.authorize && !routes.includes(route));
      if (unenforced.length > 0)
        throw new Error(`Routes added before the authz plugin are not enforced; make their plugin depend on 'authz': ${list(unenforced)}`);
    });
  },
  { name: 'authz', dependencies: ['db', 'auth', 'sensible'] },
);

/** The resource the request acts on, or undefined when its id cannot belong to anything. */
function resourceOf(authorization: RouteAuthorization, request: FastifyRequest): Resource | undefined {
  const { id: declared } = authorization;
  const id = typeof declared === 'string' ? declared : (request.params as Record<string, unknown>)[declared.param];
  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH || /[\u0000-\u001f\u007f]/.test(id)) return undefined;
  return { type: authorization.type, id };
}

function deny(reply: FastifyReply, visible: boolean): FastifyReply {
  return visible ? reply.forbidden(FORBIDDEN_MESSAGE) : reply.notFound(NOT_FOUND_MESSAGE);
}

function hooks<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function methods(route: RouteOptions): string {
  return [route.method].flat().join(',');
}
