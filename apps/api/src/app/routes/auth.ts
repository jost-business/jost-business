import type { FastifyInstance } from 'fastify';
import type { SessionDto } from '@jost/models';

const userSchema = {
  type: 'object',
  required: ['id', 'email', 'name'],
  properties: {
    id: { type: 'string' },
    email: { type: 'string' },
    name: { type: 'string' },
  },
} as const;

const sessionSchema = {
  type: 'object',
  required: ['user'],
  properties: { user: { anyOf: [userSchema, { type: 'null' }] } },
} as const;

export default async function (fastify: FastifyInstance) {
  fastify.get(
    '/auth/session',
    {
      config: { public: true },
      schema: { response: { 200: sessionSchema } },
    },
    async (request, reply): Promise<SessionDto> => {
      // Personal data: no cache along the way may keep it
      reply.header('Cache-Control', 'no-store');
      return { user: request.user };
    },
  );

  fastify.post(
    '/auth/logout',
    {
      config: { public: true },
      preHandler: fastify.requireSameOrigin,
    },
    async (request, reply) => {
      await fastify.endSession(request, reply);
      return reply.code(204).send();
    },
  );
}
