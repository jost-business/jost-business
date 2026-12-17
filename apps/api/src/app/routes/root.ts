import { FastifyInstance } from 'fastify';

export default async function (fastify: FastifyInstance) {
  fastify.get('/', { config: { public: true } }, async function () {
    return { message: 'Hello API' };
  });
}
