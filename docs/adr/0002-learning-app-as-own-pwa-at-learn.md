# 0002. Learning app as its own PWA at `/learn`

- **Status:** Accepted
- **Date:** 2026-12-13
- **Deciders:** Jost
- **Scope:** `apps/learn`, `libs/learn/*`, nginx, docker-compose

## Context

The user wants to learn Moroccan Arabic (Darija), later French, from cards
they build themselves out of Instagram reels (`docs/learn/spec.md`). Cards are
prepared at the computer and learned on computer and phone, so the app has to
be usable and installable on a phone. The repo already hosts several Angular
apps, each in its own container behind nginx (`/travel/`, `/finance/`, …), and
one PWA (`/countdown/`, `apps/pwa-countdown`). Login (`authGuard`, session
cookie) and the API are shared by all apps.

## Decision drivers

- Installable on the phone, with its own icon, and later usable offline
  (slice 2).
- Clear boundaries: learning code must not grow into the travel app.
- Reuse what exists: login, API, theme tokens, deployment pattern.
- Little extra effort to build and deploy.

## Options

### Option A: A feature area inside the travel app

- Good, because there is no new app, container or nginx location.
- Bad, because the travel app's manifest and service worker would have to
  cover learning too: one install for two unrelated purposes.
- Bad, because the travel bundle and its budget grow with audio and waveform
  code nobody planning a trip needs.

### Option B: A remote loaded by the shell

- Good, because it fits under the common shell navigation.
- Bad, because a service worker and manifest per remote are awkward; the
  shell would own the installable app, not the learning feature.

### Option C: Its own Angular app `apps/learn`, a PWA at `jost.business/learn/`

Own container (port 3011 on 127.0.0.1), nginx location `/learn/`, base href
`/learn/`, own manifest and Angular service worker, libs under `libs/learn/*`
with a new tag `scope:learn`.

- Good, because install, icon and offline cache belong to the learning app
  alone, and its scope `/learn/` keeps the service worker away from other
  apps.
- Good, because Nx module boundaries (`scope:learn`) keep the code apart;
  shared code still comes from `@jost/shared` and `@jost/models`.
- Good, because `pwa-countdown` already shows the pattern (Dockerfile,
  `ngsw-config.json`, nginx location).
- Bad, because one more container, compose service and nginx location to
  maintain.

## Decision

Chosen: **Option C**, because installability and later offline use are the
main needs, and they work cleanly only when the learning app owns its
manifest and service worker. The extra container is a known, repeated
pattern.

## Consequences

- Good: the app can be installed on the phone on its own and gets offline
  support in slice 2 without touching other apps.
- Bad: one more container and nginx block; same budget and build checks as
  the other apps.
- Follow-up: scaffold `apps/learn` with Nx, add the compose service on
  `127.0.0.1:3011`, the nginx location `/learn/`, the `scope:learn` tag and
  its boundary rule, and an e2e project `apps/learn-e2e`.
- Follow-up: the API grows a `/learn/...` module behind `requireUser`.

## Links

- `docs/learn/spec.md`
- [ADR-0003](0003-schedule-reviews-with-fsrs-on-the-server.md),
  [ADR-0004](0004-one-private-aac-clip-per-card.md),
  [ADR-0005](0005-darija-in-arabizi-only.md)
