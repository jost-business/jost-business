import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Fragment } from 'postgres';
import {
  type AdminAccountChanges,
  type AdminAccountCreate,
  type AdminAccountDto,
  type AdminPasswordChange,
  isAcceptablePassword,
  LEARN_LANGUAGE_CODES,
  type LearnLanguage,
  type LearnerProgressDto,
  PASSWORD_RULE,
} from '@jost/models';
import { accountChangesSchema, accountCreateSchema, accountIdParams, accountSchema, passwordChangeSchema, progressSchema } from '../accounts/account-schema';
import { changeAccount, createAccount, deactivateAccount, EmailTakenError, LastAdminError, reactivateAccount, setPassword } from '../accounts/accounts';
import { learnerProgress } from '../accounts/progress';
import { hashPassword } from '../auth/password';
import { authorize, authorizeOnSite } from '../plugins/authz';

interface IdParams {
  id: string;
}

const LAST_ADMIN_MESSAGE = 'The site needs at least one active admin: make someone else an admin first';
const NO_ACCOUNT_MESSAGE = 'No such account';
const SRS_OUTSIDE_SETS_MESSAGE = 'Learn SRS can only be turned on for a set the account learns';

/** Learn SRS is a way to learn a set, so only for one of its sets (ADR 0017). */
const srsWithinSets = (account: { sets: readonly string[]; srs: readonly string[] }) => account.srs.every(language => account.sets.includes(language));

/**
 * The admin app's API (ADR 0013): accounts, their admin role and sets, a new
 * password, deactivating, and a learner's progress. Each account is a `user`
 * object of the authorization model (ADR 0012), so every route asks about
 * the account it acts on, and the list shows the accounts the caller may
 * manage. Other callers get 404, as if the account did not exist.
 *
 * After every change to an account its open tabs are told through the
 * access event stream, so they show what it may do now.
 */
export default async function (fastify: FastifyInstance) {
  const { sql, pdp, accessEvents } = fastify;
  const me = (request: FastifyRequest) => (request.user as NonNullable<FastifyRequest['user']>).id;
  const manage = authorize('user', 'can_manage', { param: 'id' });

  const accounts = async (where: Fragment): Promise<AdminAccountDto[]> => {
    const rows = await sql<
      (Omit<AdminAccountDto, 'createdAt' | 'lastLoginAt' | 'disabledAt'> & Record<'createdAt' | 'lastLoginAt' | 'disabledAt', Date | null>)[]
    >`
      SELECT u.id, u.email, u.name,
        EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'admin') AS admin,
        ARRAY(SELECT m.language FROM learn_set_members m WHERE m.user_id = u.id) AS sets,
        ARRAY(SELECT m.language FROM learn_set_members m WHERE m.user_id = u.id AND m.srs) AS srs,
        ARRAY(SELECT s.language FROM learn_set_speakers s WHERE s.user_id = u.id) AS speaks,
        EXISTS (SELECT 1 FROM meal_users mu WHERE mu.user_id = u.id) AS meals,
        u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt", u.disabled_at AS "disabledAt"
      FROM users u
      WHERE ${where}
      -- Active accounts first, then by name
      ORDER BY u.disabled_at IS NOT NULL, lower(u.name), u.email
    `;
    return rows.map(row => ({
      ...row,
      sets: [...row.sets].sort(byCatalog),
      srs: [...row.srs].sort(byCatalog),
      speaks: [...row.speaks].sort(byCatalog),
      createdAt: (row.createdAt as Date).toISOString(),
      lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
      disabledAt: row.disabledAt?.toISOString() ?? null,
    }));
  };
  const account = async (id: string) => (await accounts(sql`u.id = ${id}`))[0];

  /** Answers the account as it is now, after telling its tabs. */
  const changed = async (id: string, reply: FastifyReply) => {
    accessEvents.notify([id]);
    const found = await account(id);
    return found ?? reply.notFound(NO_ACCOUNT_MESSAGE);
  };

  fastify.get(
    '/admin/accounts',
    {
      config: { authorize: authorize('app', 'can_view', 'admin') },
      schema: { response: { 200: { type: 'array', items: accountSchema } } },
    },
    async (request): Promise<AdminAccountDto[]> => accounts(pdp.filter({ type: 'user', id: me(request) }, 'can_manage', 'user', sql`u.id`)),
  );

  fastify.get<{ Params: IdParams }>(
    '/admin/accounts/:id',
    { config: { authorize: manage }, schema: { params: accountIdParams, response: { 200: accountSchema } } },
    async (request, reply) => (await account(request.params.id)) ?? reply.notFound(NO_ACCOUNT_MESSAGE),
  );

  fastify.post<{ Body: AdminAccountCreate }>(
    '/admin/accounts',
    {
      config: { authorize: authorizeOnSite('can_create_account') },
      schema: { body: accountCreateSchema, response: { 201: accountSchema } },
    },
    async (request, reply) => {
      const { password, ...rest } = request.body;
      if (!isAcceptablePassword(password)) return reply.badRequest(PASSWORD_RULE);
      if (!srsWithinSets(rest)) return reply.badRequest(SRS_OUTSIDE_SETS_MESSAGE);
      try {
        const id = await createAccount(sql, { ...rest, passwordHash: await hashPassword(password) }, me(request));
        return reply.code(201).send(await account(id));
      } catch (error) {
        if (error instanceof EmailTakenError) return reply.conflict(error.message);
        throw error;
      }
    },
  );

  fastify.put<{ Params: IdParams; Body: AdminAccountChanges }>(
    '/admin/accounts/:id',
    {
      config: { authorize: manage },
      schema: { params: accountIdParams, body: accountChangesSchema, response: { 200: accountSchema } },
    },
    async (request, reply) => {
      if (!srsWithinSets(request.body)) return reply.badRequest(SRS_OUTSIDE_SETS_MESSAGE);
      try {
        if (!(await changeAccount(sql, request.params.id, request.body, me(request)))) return reply.notFound(NO_ACCOUNT_MESSAGE);
      } catch (error) {
        if (error instanceof LastAdminError) return reply.conflict(LAST_ADMIN_MESSAGE);
        throw error;
      }
      return changed(request.params.id, reply);
    },
  );

  fastify.put<{ Params: IdParams; Body: AdminPasswordChange }>(
    '/admin/accounts/:id/password',
    { config: { authorize: manage }, schema: { params: accountIdParams, body: passwordChangeSchema, response: { 204: { type: 'null' } } } },
    async (request, reply) => {
      const { password } = request.body;
      if (!isAcceptablePassword(password)) return reply.badRequest(PASSWORD_RULE);
      if (!(await setPassword(sql, request.params.id, await hashPassword(password)))) return reply.notFound(NO_ACCOUNT_MESSAGE);
      // Its sessions have ended: its tabs go to the login page
      accessEvents.notify([request.params.id]);
      return reply.code(204).send();
    },
  );

  fastify.post<{ Params: IdParams }>(
    '/admin/accounts/:id/deactivate',
    { config: { authorize: manage }, schema: { params: accountIdParams, response: { 200: accountSchema } } },
    async (request, reply) => {
      try {
        if (!(await deactivateAccount(sql, request.params.id, me(request)))) return reply.notFound(NO_ACCOUNT_MESSAGE);
      } catch (error) {
        if (error instanceof LastAdminError) return reply.conflict(LAST_ADMIN_MESSAGE);
        throw error;
      }
      return changed(request.params.id, reply);
    },
  );

  fastify.post<{ Params: IdParams }>(
    '/admin/accounts/:id/reactivate',
    { config: { authorize: manage }, schema: { params: accountIdParams, response: { 200: accountSchema } } },
    async (request, reply) => {
      if (!(await reactivateAccount(sql, request.params.id))) return reply.notFound(NO_ACCOUNT_MESSAGE);
      return changed(request.params.id, reply);
    },
  );

  fastify.get<{ Params: IdParams }>(
    '/admin/accounts/:id/progress',
    {
      config: { authorize: authorize('user', 'can_view_progress', { param: 'id' }) },
      schema: { params: accountIdParams, response: { 200: progressSchema } },
    },
    async (request, reply): Promise<LearnerProgressDto> => (await learnerProgress(sql, request.params.id)) ?? reply.notFound(NO_ACCOUNT_MESSAGE),
  );
}

function byCatalog(a: LearnLanguage, b: LearnLanguage): number {
  return LEARN_LANGUAGE_CODES.indexOf(a) - LEARN_LANGUAGE_CODES.indexOf(b);
}
