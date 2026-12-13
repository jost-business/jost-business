# 0007. One login page for the whole site, served by the API

- **Status:** Accepted
- **Date:** 2026-12-13
- **Deciders:** Jost
- **Scope:** `apps/api`, `nginx.conf`, every app with pages behind a login
  (travel, learn, playground), the site header (`libs/shared`)

## Context

One session counts for the whole site: the API sets the `__Host-session`
cookie on path `/`, every app sends it with its API calls, and the
`AuthStore` tells the other apps and tabs about a login or logout. The login
page itself was an Angular component of the travel app at `/travel/login`,
because travel was the first app that needed one. The learn app and
playground sent visitors there; on the dev server, where every app has its
own port, that did not work without workarounds. The login belongs to the
site, not to an app. At work the user's company uses Auth0, where apps send
people to a login page of the identity provider (Universal Login), which
sets the session and redirects back.

## Decision drivers

- The login is independent of every app: it only sets the cookie; apps and
  the API check it.
- Works the same on the server and on the dev server.
- The pattern carries over to a hosted identity provider at work.
- Secure by default: no login CSRF, no open redirect, no brute force.
- Few moving parts.

## Options

### Option A: keep the login in the travel app

- Good, because it exists and is tested.
- Bad, because every other app depends on travel, and the dev server needs a
  special case per app.

### Option B: an own small Angular app at `/login/`

The login form as its own app and container; dev servers proxy `/login` to it.

- Good, because it is the same stack as everywhere else.
- Bad, because it is another container and an Angular bundle for a form with
  two fields.

### Option C: a plain HTML page served by the API at `/login`

`GET /login?returnUrl=…` renders a form; `POST /login` (a normal form post)
checks the password, sets the cookie and answers `303 See Other` to the
return URL. nginx sends `/login` to the API; dev servers proxy it like `/api`.

- Good, because it belongs to no app and needs no JavaScript; the browser and
  password managers handle a real form best.
- Good, because it is the shape of a hosted login (Auth0, Keycloak, Entra
  ID): redirect there, log in, redirect back. With a session already present,
  it sends people straight back, like single sign-on.
- Good, because `/login` is proxied like `/api`, so the dev server behaves
  like production.
- Bad, because the API serves HTML for the first time and parses
  `application/x-www-form-urlencoded`.
- Bad, because the page needs its own small stylesheet and cannot reuse
  Angular components.

## Decision

Chosen: **Option C**. It is the only option in which the login is truly
independent of the apps, it behaves the same in development and production,
and it teaches the redirect flow of the identity provider used at work.

## Consequences

- Good: apps only check the session (guard + API) and send visitors to
  `/login?returnUrl=<path>`; they contain no login form any more.
- Good: `/travel/login` redirects to `/login`, so old links keep working.
- Bad: the API now has one HTML page. It gets a strict Content Security
  Policy (no scripts, the stylesheet allowed by its hash, `form-action
'self'`, `frame-ancestors 'none'`).
- Security: the form post is refused when `Sec-Fetch-Site`, or in browsers
  without it the `Origin` header, shows another site (no login CSRF). The
  return URL is parsed as browsers parse it and must stay on this site (no
  open redirect). Attempts are rate-limited, 5 a minute per IP.
- Good: a failed session recheck (offline, API restarting) keeps the user;
  only an answer of the API ends a session in the apps.
- Follow-up: the Angular login form (`LoginPageComponent`) and
  `AuthStore.login()` are removed, and so is the JSON `POST /auth/login`:
  one way to log in, one rate limit counter.
- Follow-up: if the site ever moves to a real identity provider, apps change
  only where they send visitors to.

## Links

- [ADR-0002](0002-learning-app-as-own-pwa-at-learn.md): the learning app as an own PWA at /learn
- `apps/api/src/app/plugins/auth.ts`: the session cookie
