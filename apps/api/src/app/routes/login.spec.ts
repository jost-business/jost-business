import type { LightMyRequestResponse } from 'fastify';
import { createTestApp, type TestApp } from '../../test/test-app';

const EMAIL = 'me@example.com';
const PASSWORD = 'correct horse battery';

describe('login page', () => {
  let test: TestApp;
  // Every test posts from an address of its own: the rate limit counts per IP
  let ip = 0;
  const nextIp = () => `10.0.0.${++ip}`;

  beforeAll(async () => {
    test = await createTestApp();
    await test.createUser(EMAIL, PASSWORD, 'Me <&>');
  });

  afterAll(async () => {
    await test?.close();
  });

  function post(
    fields: Record<string, string>,
    { remoteAddress = nextIp(), site = 'same-origin' as string | undefined, origin = undefined as string | undefined } = {},
  ) {
    const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded', host: 'jost.business' };
    if (site) headers['sec-fetch-site'] = site;
    if (origin) headers['origin'] = origin;
    return test.app.inject({
      method: 'POST',
      url: '/login',
      remoteAddress,
      headers,
      payload: new URLSearchParams(fields).toString(),
    });
  }

  function sessionCookie(response: LightMyRequestResponse): string | undefined {
    const cookie = response.cookies.find(c => c.name === '__Host-session');
    return cookie ? `${cookie.name}=${cookie.value}` : undefined;
  }

  /** The value of the hidden returnUrl field, as the browser would send it back. */
  function hiddenReturnUrl(html: string): string | undefined {
    return /name="returnUrl" value="([^"]*)"/.exec(html)?.[1];
  }

  it('shows the form with the page to come back to, under a strict policy', async () => {
    const response = await test.app.inject({ method: 'GET', url: '/login?returnUrl=%2Flearn%2Fcapture' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-security-policy']).toMatch(/default-src 'none'; style-src 'sha256-[^']+'; form-action 'self'; frame-ancestors 'none'/);
    expect(response.body).toContain('<form method="post" action="/login">');
    expect(response.body).toContain('<label for="email">E-mail</label>');
    expect(hiddenReturnUrl(response.body)).toBe('/learn/capture');
  });

  it('allows exactly its own stylesheet by hash', async () => {
    const response = await test.app.inject({ method: 'GET', url: '/login' });
    const style = /<style>([\s\S]*)<\/style>/.exec(response.body)?.[1] ?? '';
    const { createHash } = await import('node:crypto');

    expect(response.headers['content-security-policy']).toContain(`'sha256-${createHash('sha256').update(style).digest('base64')}'`);
  });

  it('escapes what was typed instead of putting it into the page as HTML', async () => {
    const response = await post({ email: '"><script>alert(1)</script>', password: 'wrong' });

    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('<script>');
    expect(response.body).toContain('value="&#34;&#62;&#60;script&#62;alert(1)&#60;/script&#62;"');
  });

  it.each(['https://evil.example/', '//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', '/\r\n\\evil.example', 'learn'])(
    'only takes paths on this site as the page to come back to: %j',
    async returnUrl => {
      const response = await test.app.inject({ method: 'GET', url: `/login?returnUrl=${encodeURIComponent(returnUrl)}` });

      expect(hiddenReturnUrl(response.body)).toBe('/');
    },
  );

  it('keeps the page to come back to as the browser reads it, percent-encoded', async () => {
    const response = await test.app.inject({ method: 'GET', url: `/login?returnUrl=${encodeURIComponent('/learn/ł?q="é"')}` });

    expect(hiddenReturnUrl(response.body)).toBe('/learn/%C5%82?q=%22%C3%A9%22');
  });

  it('logs in, sets the session cookie and sends people back with a GET', async () => {
    const response = await post({ email: ` ${EMAIL.toUpperCase()} `, password: PASSWORD, returnUrl: '/learn/capture' });

    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe('/learn/capture');
    const cookie = response.cookies.find(c => c.name === '__Host-session');
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  });

  it('sends a logged-in visitor straight back, like single sign-on', async () => {
    const cookie = sessionCookie(await post({ email: EMAIL, password: PASSWORD }));
    expect(cookie).toBeDefined();

    const back = await test.app.inject({ method: 'GET', url: '/login?returnUrl=%2Ftravel%2Ftrips%2Fnew', headers: { cookie } });
    expect(back.statusCode).toBe(303);
    expect(back.headers.location).toBe('/travel/trips/new');

    const unsafe = await test.app.inject({ method: 'GET', url: '/login?returnUrl=%2F%2Fevil.example', headers: { cookie } });
    expect(unsafe.headers.location).toBe('/');

    const unicode = await test.app.inject({ method: 'GET', url: `/login?returnUrl=${encodeURIComponent('/learn/ł')}`, headers: { cookie } });
    expect(unicode.statusCode).toBe(303);
    expect(unicode.headers.location).toBe('/learn/%C5%82');

    const page = await test.app.inject({ method: 'GET', url: '/login', headers: { cookie } });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('You are logged in as Me &#60;&#38;&#62;.');
  });

  it('goes to the start page after the login when the page to come back to is on another site', async () => {
    const response = await post({ email: EMAIL, password: PASSWORD, returnUrl: '//evil.example' });

    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe('/');
  });

  it('shows the same error for a wrong password and an unknown e-mail, and keeps the e-mail', async () => {
    const wrongPassword = await post({ email: EMAIL, password: 'wrong', returnUrl: '/learn/' });
    const unknownEmail = await post({ email: 'nobody@example.com', password: 'wrong' });

    for (const response of [wrongPassword, unknownEmail]) {
      expect(response.statusCode).toBe(401);
      expect(sessionCookie(response)).toBeUndefined();
      expect(response.body).toContain('<p class="error" role="alert">Wrong e-mail or password.</p>');
    }
    expect(wrongPassword.body).toContain(`value="${EMAIL}"`);
    expect(hiddenReturnUrl(wrongPassword.body)).toBe('/learn/');
  });

  it('answers a form without a password with the page, not with JSON', async () => {
    const response = await post({ email: EMAIL, returnUrl: '/learn/' });

    expect(response.statusCode).toBe(400);
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(response.body).toContain('Enter your e-mail address and password.');
    expect(hiddenReturnUrl(response.body)).toBe('/learn/');
  });

  it('refuses a form posted from another site, so nobody is logged in to an account of theirs', async () => {
    const response = await post({ email: EMAIL, password: PASSWORD }, { site: 'cross-site' });

    expect(response.statusCode).toBe(403);
    expect(sessionCookie(response)).toBeUndefined();
    expect(response.body).toContain('Please log in on this page itself.');
  });

  it('refuses a form from another site in browsers without Fetch Metadata, by its Origin', async () => {
    const foreign = await post({ email: EMAIL, password: PASSWORD }, { site: '', origin: 'https://evil.example' });
    expect(foreign.statusCode).toBe(403);
    expect(sessionCookie(foreign)).toBeUndefined();

    const own = await post({ email: EMAIL, password: PASSWORD }, { site: '', origin: 'https://jost.business' });
    expect(own.statusCode).toBe(303);
  });

  it('answers other refused requests with the page and their own status', async () => {
    const response = await test.app.inject({
      method: 'POST',
      url: '/login',
      remoteAddress: nextIp(),
      headers: { 'content-type': 'application/xml', 'sec-fetch-site': 'same-origin' },
      payload: 'email=me',
    });

    expect(response.statusCode).toBe(415);
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(response.body).toContain('This did not work. Please log in here.');
  });

  it('stops after five attempts a minute from one address', async () => {
    const remoteAddress = nextIp();
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await post({ email: EMAIL, password: 'wrong' }, { remoteAddress })).statusCode).toBe(401);
    }

    const blocked = await post({ email: EMAIL, password: PASSWORD }, { remoteAddress });
    expect(blocked.statusCode).toBe(429);
    expect(sessionCookie(blocked)).toBeUndefined();
    expect(blocked.body).toContain('Too many attempts. Try again in a minute.');
  });
});
