import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { ensureLearnDirs, LEARN_DIR } from '../learn/audio';

/**
 * Audio files of the learning app. Nothing is served on its own path: the
 * routes check that a file belongs to the logged-in user and then use
 * reply.sendFile, which answers Range requests (Safari plays audio only
 * with them) and sends ETags.
 */
export default fp(
  async function (fastify: FastifyInstance) {
    await ensureLearnDirs();
    await fastify.register(fastifyStatic, {
      root: LEARN_DIR,
      serve: false,
      decorateReply: true,
    });
  },
  // Multipart (for uploads) is registered by the photos plugin
  { name: 'learn', dependencies: ['photos'] },
);
