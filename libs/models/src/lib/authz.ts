/**
 * Authorization requests and decisions, shaped like the OpenID AuthZEN
 * Authorization API 1.0 (Final, January 2026): a decision is asked for a
 * subject, an action and a resource, never as one "area:action" string
 * (ADR 0012). Names follow OpenFGA: lowercase singular types, `can_` + verb
 * for permissions, snake_case.
 */

/** Every resource type and the actions that can be asked about it. */
export const AUTHZ_ACTIONS = {
  site: ['can_view', 'can_create_trip', 'can_create_account', 'can_manage_labels'],
  app: ['can_view'],
  trip: ['can_view', 'can_edit', 'can_add_route_map', 'can_replace_route_map'],
  set: ['can_view', 'can_choose', 'can_join', 'can_capture', 'can_learn', 'can_wish', 'can_record'],
  source: ['can_edit'],
  card: ['can_view', 'can_learn', 'can_edit'],
  wish: ['can_view', 'can_withdraw', 'can_record'],
  user: ['can_view_progress', 'can_manage'],
  meal: ['can_view', 'can_edit'],
} as const;

export type ResourceType = keyof typeof AUTHZ_ACTIONS;
export type ActionOf<T extends ResourceType> = (typeof AUTHZ_ACTIONS)[T][number];
export type ActionName = ActionOf<ResourceType>;

/** The one site; site-wide permissions are asked on it. */
export const SITE = { type: 'site', id: 'jost' } as const satisfies Resource<'site'>;

export interface Subject {
  type: 'user';
  id: string;
  properties?: Record<string, unknown>;
}

export interface Resource<T extends ResourceType = ResourceType> {
  type: T;
  id: string;
  properties?: Record<string, unknown>;
}

export interface Action<A extends string = ActionName> {
  name: A;
  properties?: Record<string, unknown>;
}

/** One question: may this subject do this action on this resource? */
export interface EvaluationRequest {
  subject: Subject;
  action: Action;
  resource: Resource;
  context?: Record<string, unknown>;
}

/** A deny is a decision too, not an error (AuthZEN section 10). */
export interface Decision {
  decision: boolean;
  context?: Record<string, unknown>;
}

export type EvaluationsSemantic = 'execute_all' | 'deny_on_first_deny' | 'permit_on_first_permit';

/**
 * POST /access/v1/evaluations. The browser never names the subject: the API
 * takes it from the session and ignores one sent here, so nobody can ask
 * what another account may do.
 */
export interface EvaluationsRequest {
  action?: Action;
  resource?: Resource;
  context?: Record<string, unknown>;
  evaluations: { action?: Action; resource?: Resource; context?: Record<string, unknown> }[];
  options?: { evaluations_semantic?: EvaluationsSemantic };
}

export interface EvaluationsResponse {
  evaluations: Decision[];
}

/** Whether `name` is an action of this resource type. */
export function isActionOf<T extends ResourceType>(type: T, name: string): name is ActionOf<T> {
  return (AUTHZ_ACTIONS[type] as readonly string[]).includes(name);
}

export function isResourceType(type: string): type is ResourceType {
  return Object.hasOwn(AUTHZ_ACTIONS, type);
}
