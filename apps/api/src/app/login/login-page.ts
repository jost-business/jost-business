import { createHash } from 'node:crypto';
import type { UserDto } from '@jost/models';

/**
 * The site's login page: plain HTML, no scripts. Colours are the theme tokens
 * of libs/shared/src/styles/theme.scss; the page cannot load that stylesheet,
 * so the few it needs are repeated here.
 */
const STYLE = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 1rem;
  font: 1rem/1.5 system-ui, sans-serif;
  color: #102a2e;
  background: linear-gradient(135deg, #d5e6dc 0%, #eef0e7 48%, #f4ddd4 100%);
}
main {
  width: 100%;
  max-width: 24rem;
  padding: 2rem;
  border-radius: 12px;
  background: #f8f4e9;
  box-shadow: 0 8px 24px rgba(16, 42, 46, 0.1);
}
h1 { margin: 0 0 1.5rem; font-size: 1.5rem; font-weight: 500; }
form { display: grid; gap: 0.35rem; }
label { font-weight: 500; }
input {
  margin-bottom: 0.75rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid rgba(16, 42, 46, 0.3);
  border-radius: 8px;
  font: inherit;
  background: #fff;
}
input:focus-visible, button:focus-visible, a:focus-visible { outline: 3px solid #17464a; outline-offset: 2px; }
button {
  margin-top: 0.5rem;
  padding: 0.7rem 1rem;
  border: 0;
  border-radius: 8px;
  font: inherit;
  font-weight: 500;
  color: #fff;
  background: #17464a;
  cursor: pointer;
}
.error { margin: 0 0 1rem; padding: 0.7rem 0.9rem; border-radius: 8px; color: #8e2a1f; background: #fdecea; }
a { color: #17464a; }
`;

/**
 * The Content Security Policy of the page: nothing but this stylesheet, and
 * the form may only post to this site. The hash allows exactly this inline
 * style and nothing an attacker might inject.
 */
export const LOGIN_PAGE_CSP = [
  "default-src 'none'",
  `style-src 'sha256-${createHash('sha256').update(STYLE).digest('base64')}'`,
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join('; ');

export type LoginPageState = { kind: 'form'; returnUrl: string; email?: string; error?: string } | { kind: 'logged-in'; user: UserDto };

export function renderLoginPage(state: LoginPageState): string {
  const body = state.kind === 'logged-in' ? loggedIn(state.user) : form(state.returnUrl, state.email ?? '', state.error);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Log in · jost.business</title>
    <style>${STYLE}</style>
  </head>
  <body>
    <main>${body}</main>
  </body>
</html>
`;
}

function form(returnUrl: string, email: string, error: string | undefined): string {
  return `
      <h1>Log in</h1>
      ${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ''}
      <form method="post" action="/login">
        <input type="hidden" name="returnUrl" value="${escapeHtml(returnUrl)}" />
        <label for="email">E-mail</label>
        <input id="email" name="email" type="email" autocomplete="username" required maxlength="254" value="${escapeHtml(email)}"${email ? '' : ' autofocus'} />
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256"${email ? ' autofocus' : ''} />
        <button type="submit">Log in</button>
      </form>`;
}

function loggedIn(user: UserDto): string {
  return `
      <h1>Logged in</h1>
      <p>You are logged in as ${escapeHtml(user.name)}.</p>
      <p><a href="/">Go to the start page</a></p>`;
}

/** Everything a user typed or a link carried goes through here before it reaches the HTML. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}
