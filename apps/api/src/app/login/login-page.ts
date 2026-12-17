import { createHash } from 'node:crypto';
import type { UserDto } from '@jost/models';

/**
 * The site's login page: plain HTML, no scripts. Colours are the theme roles
 * of libs/shared/src/styles/theme.scss with their values; the page cannot
 * load that stylesheet, so the few it needs are repeated here (change both).
 */
const STYLE = `
:root {
  color-scheme: light;
  --jost-color-text: #1a2420;
  --jost-color-page: #f6f1e6;
  --jost-color-surface: #fffdf8;
  --jost-color-border-strong: rgba(19, 32, 27, 0.28);
  --jost-color-shadow: rgba(19, 32, 27, 0.1);
  --jost-color-primary: #1f3a30;
  --jost-color-on-primary: #f4ecd8;
  --jost-color-link: #2f5d4a;
  --jost-color-focus: #2f5d4a;
  --jost-color-accent-line: #d4b062;
  --jost-color-danger: #9b3b2f;
  --jost-color-danger-soft: #f7ede8;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 1rem;
  font: 1rem/1.5 system-ui, sans-serif;
  color: var(--jost-color-text);
  background: var(--jost-color-page);
}
main {
  width: 100%;
  max-width: 24rem;
  padding: 2rem;
  border-top: 3px solid var(--jost-color-accent-line);
  border-radius: 12px;
  background: var(--jost-color-surface);
  box-shadow: 0 8px 24px var(--jost-color-shadow);
}
h1 { margin: 0 0 1.5rem; font-size: 1.5rem; font-weight: 500; }
form { display: grid; gap: 0.35rem; }
label { font-weight: 500; }
input {
  margin-bottom: 0.75rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--jost-color-border-strong);
  border-radius: 8px;
  font: inherit;
  background: var(--jost-color-surface);
}
input:focus-visible, button:focus-visible, a:focus-visible { outline: 3px solid var(--jost-color-focus); outline-offset: 2px; }
button {
  margin-top: 0.5rem;
  padding: 0.7rem 1rem;
  border: 0;
  border-radius: 8px;
  font: inherit;
  font-weight: 500;
  color: var(--jost-color-on-primary);
  background: var(--jost-color-primary);
  cursor: pointer;
}
.error { margin: 0 0 1rem; padding: 0.7rem 0.9rem; border-radius: 8px; color: var(--jost-color-danger); background: var(--jost-color-danger-soft); }
a { color: var(--jost-color-link); }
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
