import type { EvaluationsResponse } from '@jost/models';
import { createTestApp, type TestApp } from '../../test/test-app';
import { MAX_EVALUATIONS } from './access';

describe('access routes (AuthZEN, ADR 0012)', () => {
  let test: TestApp;
  let admin: { userId: string; cookie: string };
  let user: { userId: string; cookie: string };

  beforeAll(async () => {
    test = await createTestApp();
    admin = await test.login({ admin: true });
    user = await test.login();
    await test.app.sql`INSERT INTO trips (id, destination, starts_at, ends_at) VALUES ('access-trip', 'Nowhere', '2030-01-01', '2030-01-02')`;
  });

  afterAll(() => test?.close());

  const ask = (cookie: string | undefined, body: object, headers: Record<string, string> = {}) =>
    test.app.inject({ method: 'POST', url: '/access/v1/evaluations', headers: { ...(cookie ? { cookie } : {}), ...headers }, payload: body });

  const playgroundAndTrip = {
    evaluations: [
      { action: { name: 'can_view' }, resource: { type: 'app', id: 'playground' } },
      { action: { name: 'can_edit' }, resource: { type: 'trip', id: 'access-trip' } },
      { action: { name: 'can_view' }, resource: { type: 'trip', id: 'access-trip' } },
    ],
  };

  it('answers a batch for the session account, in the order asked', async () => {
    const asAdmin = await ask(admin.cookie, playgroundAndTrip);
    expect(asAdmin.statusCode).toBe(200);
    expect(asAdmin.json<EvaluationsResponse>().evaluations).toEqual([{ decision: true }, { decision: true }, { decision: true }]);
    expect(asAdmin.headers['cache-control']).toBe('no-store');

    const asUser = await ask(user.cookie, playgroundAndTrip);
    expect(asUser.json<EvaluationsResponse>().evaluations).toEqual([{ decision: false }, { decision: false }, { decision: true }]);
  });

  it('ignores a subject in the request: a user cannot ask what the admin may do', async () => {
    const subject = { type: 'user', id: admin.userId };
    const response = await ask(user.cookie, { subject, ...playgroundAndTrip, evaluations: playgroundAndTrip.evaluations.map(item => ({ ...item, subject })) });
    expect(response.json<EvaluationsResponse>().evaluations.map(answer => answer.decision)).toEqual([false, false, true]);
  });

  it('says no to visitors for everything', async () => {
    const response = await ask(undefined, playgroundAndTrip);
    expect(response.statusCode).toBe(200);
    expect(response.json<EvaluationsResponse>().evaluations.map(answer => answer.decision)).toEqual([false, false, false]);
  });

  it('takes the top-level action and resource as defaults', async () => {
    const response = await ask(admin.cookie, {
      action: { name: 'can_view' },
      evaluations: [{ resource: { type: 'app', id: 'playground' } }, { resource: { type: 'app', id: 'admin' } }],
    });
    expect(response.json<EvaluationsResponse>().evaluations).toEqual([{ decision: true }, { decision: true }]);
  });

  it('stops at the first deny or permit when asked to', async () => {
    const firstDeny = await ask(user.cookie, { ...playgroundAndTrip, options: { evaluations_semantic: 'deny_on_first_deny' } });
    expect(firstDeny.json<EvaluationsResponse>().evaluations).toEqual([{ decision: false }]);
    const firstPermit = await ask(user.cookie, { ...playgroundAndTrip, options: { evaluations_semantic: 'permit_on_first_permit' } });
    expect(firstPermit.json<EvaluationsResponse>().evaluations).toEqual([{ decision: false }, { decision: false }, { decision: true }]);
  });

  it('refuses a batch that is too big or incomplete', async () => {
    const tooMany = Array.from({ length: MAX_EVALUATIONS + 1 }, () => playgroundAndTrip.evaluations[0]);
    expect((await ask(admin.cookie, { evaluations: tooMany })).statusCode).toBe(400);
    expect((await ask(admin.cookie, { evaluations: [{ resource: { type: 'app', id: 'admin' } }] })).statusCode).toBe(400);
  });

  it('answers unknown types and actions with no, not an error', async () => {
    const response = await ask(admin.cookie, {
      evaluations: [
        { action: { name: 'can_fly' }, resource: { type: 'trip', id: 'access-trip' } },
        { action: { name: 'can_view' }, resource: { type: 'spaceship', id: '1' } },
      ],
    });
    expect(response.json<EvaluationsResponse>().evaluations).toEqual([{ decision: false }, { decision: false }]);
  });

  it('answers one evaluation and echoes X-Request-ID', async () => {
    const response = await test.app.inject({
      method: 'POST',
      url: '/access/v1/evaluation',
      headers: { cookie: admin.cookie, 'x-request-id': 'req-42' },
      payload: { subject: { type: 'user', id: 'ignored' }, action: { name: 'can_create_trip' }, resource: { type: 'site', id: 'jost' } },
    });
    expect(response.json()).toEqual({ decision: true });
    expect(response.headers['x-request-id']).toBe('req-42');
  });

  it('refuses requests from other sites', async () => {
    const response = await ask(admin.cookie, playgroundAndTrip, { 'sec-fetch-site': 'cross-site' });
    expect(response.statusCode).toBe(403);
  });

  it('answers 403 for a visible object and 404 for a hidden one', async () => {
    const editTrip = await test.app.inject({ method: 'PUT', url: '/trips/access-trip', headers: { cookie: user.cookie }, payload: {} });
    expect(editTrip.statusCode).toBe(403);
    const capture = await test.app.inject({ method: 'GET', url: '/learn/sets/darija/sources', headers: { cookie: user.cookie } });
    expect(capture.statusCode).toBe(404);
  });
});
