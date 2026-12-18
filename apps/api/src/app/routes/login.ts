import type { FastifyError, FastifyInstance, FastifyReply } from 'fastify';
import { findUserByPassword } from '../auth/credentials';
import { safeReturnUrl } from '../auth/return-url';
import { LOGIN_PAGE_CSP, type LoginPageState, renderLoginPage } from '../login/login-page';

interface LoginForm {
  email: string;
  password: string;
  returnUrl?: string;
}

const returnUrlSchema = { type: 'string', maxLength: 2000 } as const;

/**
 * The site's one login page (ADR 0007), at /login next to /api: nginx and the
 * dev servers send it here. Apps send visitors to /login?returnUrl=<path>;
 * the page sets the session cookie and sends them back, like the login page
 * of an identity provider.
 *
 * Not wrapped in fastify-plugin on purpose: the form parser and the error
 * handler below stay inside this plugin and do not reach the JSON routes.
 */
export default async function (fastify: FastifyInstance) {
  // Browsers post forms as application/x-www-form-urlencoded
  fastify.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 4096 }, (_request, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  // Errors before the handler (validation, rate limit, a body that is too
  // large or no form) are answered with the page too, with their own status,
  // not with JSON the browser would show as text
  fastify.setErrorHandler<FastifyError>((error, request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    // A rate-limited post is refused before its body is read: the way back is lost then
    const sent = (request.body as Partial<LoginForm> | undefined) ?? (request.query as Partial<LoginForm> | undefined);
    const returnUrl = safeReturnUrl(sent?.returnUrl);
    if (status >= 500) request.log.error(error);
    return sendPage(reply.code(status), { kind: 'form', returnUrl, error: errorMessage(status, request.method, !!error.validation) });
  });

  fastify.get<{ Querystring: { returnUrl?: string } }>(
    '/login',
    {
      config: { public: true },
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { returnUrl: returnUrlSchema },
        },
      },
    },
    async (request, reply) => {
      const returnUrl = safeReturnUrl(request.query.returnUrl);
      // Already logged in: straight back, like single sign-on at an identity provider
      if (request.user && request.query.returnUrl) return reply.redirect(returnUrl, 303);
      if (request.user) return sendPage(reply, { kind: 'logged-in', user: request.user });
      return sendPage(reply, { kind: 'form', returnUrl });
    },
  );

  fastify.post<{ Body: LoginForm }>(
    '/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', minLength: 3, maxLength: 254 },
            // Upper bound so nobody can make the server hash megabytes
            password: { type: 'string', minLength: 1, maxLength: 256 },
            returnUrl: returnUrlSchema,
          },
        },
      },
      // Slows down password guessing: 5 attempts per minute and IP
      config: { public: true, rateLimit: { max: 5, timeWindow: '1 minute' } },
      // A form on another site must not log people in to an account of the attacker (login CSRF)
      preHandler: fastify.requireSameOrigin,
    },
    async (request, reply) => {
      const { email, password } = request.body;
      const returnUrl = safeReturnUrl(request.body.returnUrl);
      const user = await findUserByPassword(fastify.sql, email, password);
      if (!user) return sendPage(reply.code(401), { kind: 'form', returnUrl, email, error: 'Wrong e-mail or password.' });
      if (user.disabled)
        return sendPage(reply.code(403), { kind: 'form', returnUrl, email, error: 'This account has been deactivated. Ask the admin of the site.' });

      await fastify.startSession(reply, user.id);
      // 303: the browser follows with a GET, so a reload does not post the password again
      return reply.redirect(returnUrl, 303);
    },
  );
}

function errorMessage(status: number, method: string, invalid: boolean): string {
  if (status === 429) return 'Too many attempts. Try again in a minute.';
  if (status === 403) return 'Please log in on this page itself.';
  if (invalid && method === 'POST') return 'Enter your e-mail address and password.';
  if (status < 500) return 'This did not work. Please log in here.';
  return 'Something went wrong. Please try again.';
}

function sendPage(reply: FastifyReply, state: LoginPageState): FastifyReply {
  return (
    reply
      .header('Content-Security-Policy', LOGIN_PAGE_CSP)
      // Personal (the name) and with a form: no cache may keep it
      .header('Cache-Control', 'no-store')
      .type('text/html; charset=utf-8')
      .send(renderLoginPage(state))
  );
}
