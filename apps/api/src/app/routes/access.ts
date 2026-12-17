import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Action, Decision, EvaluationRequest, EvaluationsRequest, EvaluationsResponse, EvaluationsSemantic, Resource, Subject } from '@jost/models';

/** More than any page asks for at once; a bigger batch is a mistake or abuse. */
export const MAX_EVALUATIONS = 50;

const objectSchema = { type: 'object' } as const;
const resourceSchema = {
  type: 'object',
  required: ['type', 'id'],
  properties: {
    type: { type: 'string', minLength: 1, maxLength: 32 },
    id: { type: 'string', minLength: 1, maxLength: 200 },
    properties: objectSchema,
  },
} as const;
const actionSchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string', minLength: 1, maxLength: 64 }, properties: objectSchema },
} as const;
const decisionSchema = {
  type: 'object',
  required: ['decision'],
  properties: { decision: { type: 'boolean' }, context: objectSchema },
} as const;

/** Unknown fields are ignored, as the spec demands: no additionalProperties: false here. */
const evaluationRequestSchema = {
  type: 'object',
  required: ['action', 'resource'],
  properties: { subject: objectSchema, action: actionSchema, resource: resourceSchema, context: objectSchema },
} as const;

const evaluationsRequestSchema = {
  type: 'object',
  required: ['evaluations'],
  properties: {
    subject: objectSchema,
    action: actionSchema,
    resource: resourceSchema,
    context: objectSchema,
    evaluations: {
      type: 'array',
      maxItems: MAX_EVALUATIONS,
      items: { type: 'object', properties: { subject: objectSchema, action: actionSchema, resource: resourceSchema, context: objectSchema } },
    },
    options: {
      type: 'object',
      properties: { evaluations_semantic: { enum: ['execute_all', 'deny_on_first_deny', 'permit_on_first_permit'] } },
    },
  },
} as const;

/**
 * The PDP for the browser, as the OpenID AuthZEN Authorization API 1.0
 * defines it (ADR 0012): POST /access/v1/evaluation for one decision,
 * /access/v1/evaluations for a batch. The apps use it to show only what
 * the account may do; the API enforces the same decisions on every route.
 *
 * The subject is always the session's account. One named in the request is
 * ignored, so nobody can find out what another account may do; visitors get
 * no for everything. A deny is a 200 with `decision: false`, not an error.
 */
export default async function (fastify: FastifyInstance) {
  const subjectOf = (request: FastifyRequest): Subject | null => (request.user ? { type: 'user', id: request.user.id } : null);

  const common = {
    config: { public: true as const, rateLimit: { max: 120, timeWindow: '1 minute' } },
    preHandler: fastify.requireSameOrigin,
  };

  fastify.post<{ Body: Omit<EvaluationRequest, 'subject'> }>(
    '/access/v1/evaluation',
    { ...common, schema: { body: evaluationRequestSchema, response: { 200: decisionSchema } } },
    async (request, reply): Promise<Decision> => {
      privateAnswer(request, reply);
      const { action, resource, context } = request.body;
      const [decision] = await decide(fastify, subjectOf(request), [{ action, resource, context }]);
      return decision;
    },
  );

  fastify.post<{ Body: EvaluationsRequest }>(
    '/access/v1/evaluations',
    {
      ...common,
      schema: {
        body: evaluationsRequestSchema,
        response: { 200: { type: 'object', required: ['evaluations'], properties: { evaluations: { type: 'array', items: decisionSchema } } } },
      },
    },
    async (request, reply): Promise<EvaluationsResponse> => {
      privateAnswer(request, reply);
      const { action, resource, context, options } = request.body;
      // An empty batch is one evaluation of the defaults (AuthZEN 7.1)
      const items = request.body.evaluations.length > 0 ? request.body.evaluations : [{}];
      const asked = items.map(item => ({ action: item.action ?? action, resource: item.resource ?? resource, context: item.context ?? context }));
      if (asked.some(item => !item.action || !item.resource)) {
        return reply.badRequest('Every evaluation needs an action and a resource, its own or the defaults');
      }
      const decisions = await decide(fastify, subjectOf(request), asked as Complete[]);
      return { evaluations: shortCircuit(decisions, options?.evaluations_semantic) };
    },
  );
}

type Complete = { action: Action; resource: Resource; context?: Record<string, unknown> };

function decide(fastify: FastifyInstance, subject: Subject | null, asked: Complete[]): Promise<Decision[]> {
  // Visitors are asked about nothing: the PDP says no to a missing subject
  if (!subject) return Promise.resolve(asked.map(() => ({ decision: false })));
  return fastify.pdp.evaluations(
    asked.map(({ action, resource, context }) => ({ subject, action: { name: action.name }, resource, context }) as EvaluationRequest),
  );
}

/**
 * AuthZEN's batch semantics: all answers, or only up to the first deny (like
 * &&) or the first permit (like ||). All are computed in one query anyway;
 * the cut only shortens the answer.
 */
function shortCircuit(decisions: Decision[], semantic: EvaluationsSemantic | undefined): Decision[] {
  const stopAt = semantic === 'deny_on_first_deny' ? false : semantic === 'permit_on_first_permit' ? true : undefined;
  if (stopAt === undefined) return decisions;
  const index = decisions.findIndex(answer => answer.decision === stopAt);
  return index === -1 ? decisions : decisions.slice(0, index + 1);
}

/** Decisions are about the person asking: no cache may keep them. Echoes X-Request-ID as the spec asks. */
function privateAnswer(request: FastifyRequest, reply: FastifyReply): void {
  reply.header('Cache-Control', 'no-store');
  const requestId = request.headers['x-request-id'];
  if (typeof requestId === 'string' && requestId.length <= 200) reply.header('X-Request-ID', requestId);
}
