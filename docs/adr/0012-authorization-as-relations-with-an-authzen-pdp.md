# 0012. Authorization as relations, decided by an AuthZEN-shaped PDP

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Jost
- **Scope:** `apps/api` (`app/authz/`, `plugins/authz.ts`, every route,
  `routes/access.ts`, migration 013), `libs/models` (`authz.ts`),
  `libs/shared` (access store, guard, header), every app that hides what an
  account may not do

## Context

Until now a login meant "may do everything": trips, photos, route maps,
capture and the playground were open to every account, and the routes
checked only `request.user`. A second account (a learner of another
language, see ADR 0013) needs to see less than the owner. The same kind of
access control is needed at work, so the design should carry over: from
"admin or not" today to "this person may learn this set" and later per-object
rules.

## Decision drivers

- Deny by default: a route that forgets to say what it needs must not open.
- Decisions per object, not only per role: "may learn _this_ set".
- One place that decides; routes and UI only ask (PDP/PEP split).
- Standard names and shapes, so the module can be swapped for a product
  (OpenFGA, SpiceDB, Topaz) and the knowledge carries over.
- One source of truth for facts; no second copy to keep consistent.
- Lists filtered in the database, not after loading.

## Options

### Option A: role checks in the routes

`if (!isAdmin(request.user)) return 403` where needed.

- Good, because it is the least code.
- Bad, because nothing notices a forgotten check, rules scatter over the
  routes and the UI, and "this set" does not fit a role.

### Option B: RBAC with permission strings

Roles map to strings like `gallery:edit-trip`; routes require a string.

- Good, because it is simple and widely known (OAuth scopes look like this).
- Bad, because a string cannot name an object: per-set rules end up as
  `set:german:learn` or as extra code next to the check.

### Option C: relations in code, Zanzibar style, behind an AuthZEN interface

An authorization model of types, relations and permissions derived from
them (OpenFGA's modelling language), evaluated by an own module that reads
the relations from the domain tables. Requests and answers follow the
OpenID AuthZEN Authorization API 1.0 (Final, 11 January 2026).

- Good, because objects are first-class, roles are just a relation
  (`site#admin`), and the interface is the standard one.
- Good, because a permission compiles to one SQL expression: one decision,
  a batch in one query, and list filters all use it.
- Bad, because it is more code than A or B, and the module is ours to keep
  correct.

### Option D: OpenFGA or SpiceDB as a service

- Good, because it is the real product with tooling.
- Bad, because relations would live in a second store that has to be
  written on every change and kept consistent, for two accounts.

## Decision

Chosen: **Option C**. It is the only option that meets "per object" and
"deny by default" without a second datastore, and because it speaks
AuthZEN, moving to D later replaces one module, not the routes.

- **Model** (`apps/api/src/app/authz/model.ts`): types `site`, `app`,
  `trip`, `set` (and `card`, `user` with ADR 0013), written as OpenFGA's
  DSL in its comment. Relations name their source: `site#admin` is
  `user_roles`; `trip#parent` is the one site. Conditions (ABAC) read the
  resource's attributes in the database (`route_map_absent`) instead of
  trusting what the caller says about it.
- **Names**: lowercase singular types, objects `type:id`, relations as
  nouns, permissions `can_` + verb, snake_case. No `area:action` strings:
  those stay the format of OAuth scopes, which delegate a whole kind of
  access to an app and are a layer in front of this one.
- **Roles**: only `admin` is stored. Every active account is a user; what
  it may learn comes from its set memberships.
- **PDP** (`authz/pdp.ts`): `evaluate`, `evaluations` (one query for a
  batch) and `filter` (the SQL form of AuthZEN's resource search). Async,
  so a remote PDP fits behind it.
- **PEP** (`plugins/authz.ts`): every route declares
  `config.authorize` (type, action, id or param) or `config.public`; the
  API does not start otherwise. The check runs onRequest, before the body
  is read: 401 without a login; a no is 403 if the caller may `can_view`
  the object and 404 if not, so the API does not reveal what exists.
- **Browser**: `POST /access/v1/evaluation(s)` as AuthZEN defines them,
  rate limited, `no-store`. The subject is always the session's account; one
  in the request is ignored. Visitors get no for everything. The apps ask
  only for what a page shows and treat the answers as hints; the API
  enforces.
- **Access changes are pushed** (`GET /access/v1/events`, Server-Sent
  Events, for any logged-in account): when an admin changes an account's
  role, sets or password or deactivates it, the API sends `access-changed`
  to that account's open tabs. The tab checks its session again, drops the
  decisions it cached and asks them anew; in apps that route
  (`provideAccessRecheck()`) the route guards decide again, so a page it
  may no longer see is left (for the login page when the session has
  ended). The API ends a stream when its session is no longer valid,
  checked after every event and with the heartbeat comment every 25 s, so
  expired sessions and the `delete-user` CLI end streams too; nginx passes
  the stream on unbuffered, and on SIGTERM the API closes all streams.
  The browser reconnects by itself only after a dropped connection: a
  refused one (nginx's 502 while the API restarts) is opened again by the
  app, waiting up to a minute, and every reconnect counts as a change,
  since nothing was sent meanwhile. Who has a stream open is kept in the API
  process's memory, enough for one instance.
- **Matrix as data** (`authz/matrix.ts`): the table below is generated from
  it (`UPDATE_AUTHZ_MATRIX=1 npx nx test api`). The tests ask the PDP every row
  for every kind of caller, call every authorized route as each of them, and
  fail when this table differs from the data.

<!-- authz-matrix:start (generated from apps/api/src/app/authz/matrix.ts) -->

| Use case                                                                       | Action                  | Resource                                      | Visitor | User of another set | Learner of the set | SRS learner of the set | Speaker of the set | Has Meals | Admin | Derived from                                          |
| ------------------------------------------------------------------------------ | ----------------------- | --------------------------------------------- | :-----: | :-----------------: | :----------------: | :--------------------: | :----------------: | :-------: | :---: | ----------------------------------------------------- |
| See the site                                                                   | `can_view`              | `site:jost`                                   |    –    |          ✓          |         ✓          |           ✓            |         ✓          |     ✓     |   ✓   | `[user:*]`                                            |
| New trip                                                                       | `can_create_trip`       | `site:jost`                                   |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `admin`                                               |
| See a trip                                                                     | `can_view`              | `trip:matrix-trip`                            |    –    |          ✓          |         ✓          |           ✓            |         ✓          |     ✓     |   ✓   | `[user:*]`                                            |
| Edit a trip, add / delete / reorder / label photos                             | `can_edit`              | `trip:matrix-trip`                            |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `admin from parent`                                   |
| Add a route map (the trip has none)                                            | `can_add_route_map`     | `trip:matrix-trip`                            |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `can_edit with route_map_absent`                      |
| Add a route map (the trip has one)                                             | `can_add_route_map`     | `trip:matrix-trip-with-map`                   |    –    |          –          |         –          |           –            |         –          |     –     |   –   | `can_edit with route_map_absent`                      |
| Replace a route map (the trip has one)                                         | `can_replace_route_map` | `trip:matrix-trip-with-map`                   |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `can_edit with route_map_present`                     |
| Replace a route map (the trip has none)                                        | `can_replace_route_map` | `trip:matrix-trip`                            |    –    |          –          |         –          |           –            |         –          |     –     |   –   | `can_edit with route_map_present`                     |
| Open Playground                                                                | `can_view`              | `app:playground`                              |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `admin from parent`                                   |
| Open Admin                                                                     | `can_view`              | `app:admin`                                   |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `admin from parent`                                   |
| Open a set: its cards, listening, words (each card checked as below)           | `can_view`              | `set:darija`                                  |    –    |          –          |         ✓          |           ✓            |         –          |     –     |   ✓   | `learner or editor`                                   |
| Choose a language                                                              | `can_choose`            | `set:darija`                                  |    –    |          –          |         ✓          |           ✓            |         –          |     –     |   ✓   | `learner or editor`                                   |
| Learn a language or stop learning it (at least one stays)                      | `can_join`              | `set:darija`                                  |    –    |          ✓          |         ✓          |           ✓            |         ✓          |     ✓     |   ✓   | `[user:*]`                                            |
| Learn SRS in a set: its review queue and practice                              | `can_learn`             | `set:darija`                                  |    –    |          –          |         –          |           ✓            |         –          |     –     |   –   | `srs_learner`                                         |
| Capture: list, record and cut cards for a set                                  | `can_capture`           | `set:darija`                                  |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `editor` (= `admin from parent`)                      |
| Cut cards from, change, label, mark done or delete a recording                 | `can_edit`              | `source:00000000-0000-4000-8000-00000000a001` |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `editor from parent`                                  |
| See a card in the lists, hear its clip                                         | `can_view`              | `card:00000000-0000-4000-8000-00000000c001`   |    –    |          –          |         ✓          |           ✓            |         –          |     –     |   ✓   | `can_view from parent`                                |
| Rate a card (Learn SRS); in the review queue and practice                      | `can_learn`             | `card:00000000-0000-4000-8000-00000000c001`   |    –    |          –          |         –          |           ✓            |         –          |     –     |   –   | `can_learn from parent`                               |
| Edit a card, label words                                                       | `can_edit`              | `card:00000000-0000-4000-8000-00000000c001`   |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `editor from parent`                                  |
| Wish for words in a set, see the wishes one asked for                          | `can_wish`              | `set:darija`                                  |    –    |          –          |         ✓          |           ✓            |         –          |     –     |   ✓   | `learner or editor`                                   |
| Record a set's wishes as cards                                                 | `can_record`            | `set:darija`                                  |    –    |          –          |         –          |           –            |         ✓          |     –     |   ✓   | `speaker or editor`                                   |
| See a wish (the learner wished it)                                             | `can_view`              | `wish:00000000-0000-4000-8000-00000000d001`   |    –    |          –          |         ✓          |           –            |         ✓          |     –     |   ✓   | `wisher or speaker from parent or editor from parent` |
| Withdraw a wish (the learner wished it)                                        | `can_withdraw`          | `wish:00000000-0000-4000-8000-00000000d001`   |    –    |          –          |         ✓          |           –            |         –          |     –     |   ✓   | `wisher or editor from parent`                        |
| Record a wish: it becomes a card                                               | `can_record`            | `wish:00000000-0000-4000-8000-00000000d001`   |    –    |          –          |         –          |           –            |         ✓          |     –     |   ✓   | `can_record from parent`                              |
| Create, rename and delete labels (shared by all sets)                          | `can_manage_labels`     | `site:jost`                                   |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `admin`                                               |
| Create accounts                                                                | `can_create_account`    | `site:jost`                                   |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `admin`                                               |
| See an account's learning progress                                             | `can_view_progress`     | `user:00000000-0000-4000-8000-00000000e001`   |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `admin from parent`                                   |
| Change name, admin role, sets, password; deactivate and reactivate             | `can_manage`            | `user:00000000-0000-4000-8000-00000000e001`   |    –    |          –          |         –          |           –            |         –          |     –     |   ✓   | `admin from parent`                                   |
| Open Meals: own days, add a meal, search foods, daily goal                     | `can_view`              | `app:meals`                                   |    –    |          –          |         –          |           –            |         –          |     ✓     |   ✓   | `member or admin from parent`                         |
| See a meal, its photo and its estimates (the eater ate it)                     | `can_view`              | `meal:00000000-0000-4000-8000-00000000f001`   |    –    |          –          |         –          |           –            |         –          |     ✓     |   ✓   | `owner or admin from parent`                          |
| Confirm, change, repeat or delete a meal, estimate it again (the eater ate it) | `can_edit`              | `meal:00000000-0000-4000-8000-00000000f001`   |    –    |          –          |         –          |           –            |         –          |     ✓     |   –   | `owner`                                               |

<!-- authz-matrix:end -->

## Consequences

- Good: a new route without a declaration stops the API at startup; a
  permission without a matrix row fails the tests.
- Good: decisions per object are the normal case; adding a type or
  relation is a model change, not a new kind of check. Accounts became
  `user` objects for the admin app the same way (`can_manage`,
  `can_view_progress`, `admin from parent`).
- Bad: the PDP is ours. Its tests (matrix, unknown objects and actions,
  model consistency at startup) are what keeps it honest.
- Bad: the browser may show something a moment too long after rights
  change. The API is never wrong about it; the apps refetch decisions when
  the session changes, and access changes are pushed to open tabs. Each
  app on a page (the header is its own) holds its own stream; HTTP/2 keeps
  that to one connection.
- Passwords set for accounts need 9 characters, an uppercase letter and a
  special character (decided by the user). NIST SP 800-63B now advises
  length and a check against common passwords instead of composition rules;
  worth knowing when this reaches work.
- Follow-up at work: an identity provider maps onto the model as a source.
  An Entra ID or Keycloak group or app role becomes `site#admin` (read from
  the token's claims instead of `user_roles`); OAuth scopes in the token
  stay the delegation layer in front of the PEP. Several API instances
  would need Postgres `LISTEN/NOTIFY` for pushed access changes.
- Follow-up: moving to OpenFGA means writing the relations there on every
  change and replacing `pdp.ts`; routes, matrix and browser stay.

## Links

- OpenID AuthZEN Authorization API 1.0:
  https://openid.net/specs/authorization-api-1_0.html
- OpenFGA modelling: https://openfga.dev/docs/modeling
- ADR 0007 (the login), ADR 0013 (language sets).
