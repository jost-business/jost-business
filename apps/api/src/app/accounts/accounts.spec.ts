import { randomUUID } from 'node:crypto';
import { createTestApp, type TestApp } from '../../test/test-app';
import { assertAnActiveAdminRemains, deactivateAccount, deleteAccount, LastAdminError, lockAdmins, reactivateAccount } from './accounts';

const PASSWORD = 'Correct horse battery!';

describe('accounts (ADR 0013)', () => {
  let test: TestApp;
  let ip = 0;

  beforeAll(async () => {
    test = await createTestApp();
  });

  afterAll(() => test?.close());

  /** Posts the login form as a browser on this site would, each from an address of its own (rate limit). */
  function logIn(email: string, password = PASSWORD) {
    return test.app.inject({
      method: 'POST',
      url: '/login',
      remoteAddress: `10.1.0.${++ip}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', host: 'jost.business', 'sec-fetch-site': 'same-origin' },
      payload: new URLSearchParams({ email, password }).toString(),
    });
  }

  const sessionUser = async (cookie: string) => (await test.app.inject({ url: '/auth/session', headers: { cookie } })).json<{ user: unknown }>().user;

  /** An admin to act, so the accounts under test are never the last one. */
  async function anAdmin() {
    return (await test.login({ admin: true })).userId;
  }

  it('logs a deactivated account out everywhere at once, refuses its login, and lets it back in when reactivated', async () => {
    const admin = await anAdmin();
    const email = `${randomUUID()}@test`;
    const userId = await test.createUser(email, PASSWORD);
    const cookie = (await logIn(email)).cookies.find(c => c.name === '__Host-session');
    const session = `${cookie?.name}=${cookie?.value}`;
    expect(await sessionUser(session)).toMatchObject({ id: userId });

    expect(await deactivateAccount(test.app.sql, userId, admin)).toBe(true);

    expect(await sessionUser(session)).toBeNull();
    expect(await test.app.sql`SELECT 1 FROM sessions WHERE user_id = ${userId}`).toHaveLength(0);
    const refused = await logIn(email);
    expect(refused.statusCode).toBe(403);
    expect(refused.body).toContain('This account has been deactivated');
    expect(refused.cookies.find(c => c.name === '__Host-session')).toBeUndefined();
    // Only who knows the password learns that: a wrong one gets the usual answer
    const guessed = await logIn(email, 'Wrong guess 1!');
    expect(guessed.statusCode).toBe(401);
    expect(guessed.body).toContain('Wrong e-mail or password.');
    expect(await test.app.sql`SELECT disabled_by FROM users WHERE id = ${userId}`).toEqual([{ disabled_by: admin }]);

    expect(await reactivateAccount(test.app.sql, userId)).toBe(true);
    expect((await logIn(email)).statusCode).toBe(303);
  });

  it('refuses the session of a deactivated account by itself, before its sessions are deleted', async () => {
    const { userId, cookie } = await test.login();
    expect(await sessionUser(cookie)).toMatchObject({ id: userId });

    // Only the column: the session row is still there
    await test.app.sql`UPDATE users SET disabled_at = now() WHERE id = ${userId}`;

    const response = await test.app.inject({ url: '/auth/session', headers: { cookie } });
    expect(response.json<{ user: unknown }>().user).toBeNull();
    expect(response.cookies.find(c => c.name === '__Host-session')?.value).toBe('');
  });

  it('does not revive a session started while the account was being deactivated', async () => {
    const admin = await anAdmin();
    const { userId, cookie } = await test.login();
    await deactivateAccount(test.app.sql, userId, admin);
    // The login that passed its password check just before the deactivation
    const late = await test.login();
    await test.app.sql`UPDATE sessions SET user_id = ${userId} WHERE user_id = ${late.userId}`;

    await reactivateAccount(test.app.sql, userId);

    expect(await sessionUser(late.cookie)).toBeNull();
    expect(await sessionUser(cookie)).toBeNull();
  });

  it('keeps when and by whom an account was deactivated when it is deactivated again', async () => {
    const [first, second] = [await anAdmin(), await anAdmin()];
    const userId = await test.createUser(`${randomUUID()}@test`, PASSWORD);
    await deactivateAccount(test.app.sql, userId, first);
    const [before] = await test.app.sql`SELECT disabled_at, disabled_by FROM users WHERE id = ${userId}`;

    await deactivateAccount(test.app.sql, userId, second);

    expect(await test.app.sql`SELECT disabled_at, disabled_by FROM users WHERE id = ${userId}`).toEqual([before]);
  });

  it('is no admin to the PDP while deactivated', async () => {
    const actor = await anAdmin();
    const admin = await anAdmin();
    const asks = async () =>
      (await test.app.pdp.evaluate({ subject: { type: 'user', id: admin }, action: { name: 'can_create_trip' }, resource: { type: 'site', id: 'jost' } }))
        .decision;
    expect(await asks()).toBe(true);

    await deactivateAccount(test.app.sql, admin, actor);

    expect(await asks()).toBe(false);
  });

  it('notes the last login', async () => {
    const email = `${randomUUID()}@test`;
    const userId = await test.createUser(email, PASSWORD);
    expect(await test.app.sql`SELECT last_login_at FROM users WHERE id = ${userId}`).toEqual([{ last_login_at: null }]);

    await logIn(email);

    const [{ last_login_at }] = await test.app.sql<{ last_login_at: Date }[]>`SELECT last_login_at FROM users WHERE id = ${userId}`;
    expect(Date.now() - last_login_at.getTime()).toBeLessThan(60_000);
  });

  it('answers false for an account that does not exist', async () => {
    expect(await deactivateAccount(test.app.sql, randomUUID(), null)).toBe(false);
    expect(await reactivateAccount(test.app.sql, randomUUID())).toBe(false);
  });

  it('deletes an account with its progress for good, and keeps the cards of its sets', async () => {
    const admin = await anAdmin();
    const email = `${randomUUID()}@test`;
    const userId = await test.createUser(email, PASSWORD);
    await test.app.sql`INSERT INTO learn_set_members (user_id, language, assigned_by) VALUES (${userId}, 'darija', ${admin})`;
    await test.app.sql`UPDATE users SET disabled_by = ${userId} WHERE id = ${admin}`;

    expect(await deleteAccount(test.app.sql, email.toUpperCase())).toBe(true);

    expect(await test.app.sql`SELECT 1 FROM users WHERE id = ${userId}`).toHaveLength(0);
    expect(await test.app.sql`SELECT 1 FROM learn_set_members WHERE user_id = ${userId}`).toHaveLength(0);
    // Who it changed keeps the change, without the name of who did it
    expect(await test.app.sql`SELECT disabled_by FROM users WHERE id = ${admin}`).toEqual([{ disabled_by: null }]);
    expect(await deleteAccount(test.app.sql, email)).toBe(false);
  });

  describe('the last active admin', () => {
    // A database of their own: here the admins are counted
    let alone: TestApp;

    beforeEach(async () => {
      alone = await createTestApp();
    });

    afterEach(() => alone?.close());

    it('cannot be deleted', async () => {
      const only = await alone.createUser(`${randomUUID()}@test`, PASSWORD);
      await alone.app.sql`INSERT INTO user_roles (user_id, role) VALUES (${only}, 'admin')`;
      const [{ email }] = await alone.app.sql<{ email: string }[]>`SELECT email FROM users WHERE id = ${only}`;
      await expect(deleteAccount(alone.app.sql, email)).rejects.toThrow(LastAdminError);
      expect(await alone.app.sql`SELECT 1 FROM users WHERE id = ${only}`).toHaveLength(1);
    });

    it('cannot be deactivated, and a deactivated admin does not count', async () => {
      const first = (await alone.login({ admin: true })).userId;
      const second = (await alone.login({ admin: true })).userId;

      expect(await deactivateAccount(alone.app.sql, second, first)).toBe(true);
      await expect(deactivateAccount(alone.app.sql, first, first)).rejects.toThrow(LastAdminError);
      // Nothing of the refused change stays
      expect(await alone.app.sql`SELECT disabled_at FROM users WHERE id = ${first}`).toEqual([{ disabled_at: null }]);

      await reactivateAccount(alone.app.sql, second);
      expect(await deactivateAccount(alone.app.sql, first, second)).toBe(true);
    });

    it('stays when two admins deactivate each other at the same moment', async () => {
      const first = (await alone.login({ admin: true })).userId;
      const second = (await alone.login({ admin: true })).userId;
      // A: deactivates the second admin, has checked, and has not committed yet
      let checked!: () => void;
      let release!: () => void;
      const hasChecked = new Promise<void>(resolve => (checked = resolve));
      const gate = new Promise<void>(resolve => (release = resolve));
      const a = alone.app.sql.begin(async tx => {
        await lockAdmins(tx);
        await tx`UPDATE users SET disabled_at = now() WHERE id = ${second}`;
        await assertAnActiveAdminRemains(tx);
        checked();
        await gate;
      });
      await hasChecked;

      // B: the second admin deactivates the first meanwhile. Without the lock
      // it would see A's admin still active, pass, and leave none
      const b = deactivateAccount(alone.app.sql, first, second);
      await new Promise(resolve => setTimeout(resolve, 300));
      release();

      const [doneA, doneB] = await Promise.allSettled([a, b]);
      expect(doneA.status).toBe('fulfilled');
      expect(doneB).toMatchObject({ status: 'rejected', reason: expect.any(LastAdminError) });
      const [{ active }] = await alone.app.sql<{ active: number }[]>`SELECT count(*)::int AS active FROM users WHERE disabled_at IS NULL`;
      expect(active).toBe(1);
    });
  });
});
