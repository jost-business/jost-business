# 0011. Visitors browse the cards of one shared account

- **Status:** Superseded by [ADR-0013](0013-language-sets-with-per-user-progress.md)
- **Date:** 2026-12-17
- **Deciders:** Jost
- **Scope:** `apps/api` (learn routes, migration 012, `cli/share-learn`),
  `apps/learn` (routes), `libs/learn/review` (browse page), site header
  (`libs/shared/src/components/header-*`)

## Context

Until now every page and route of the learning app needed a login (spec:
"personal use, behind the existing login"; ADR 0004: clips only behind the
login). The user wants the Learn link in the site header for visitors too,
without the submenu, so someone who is not logged in can go through the
cards without rating them. The user chose: visitors see **all** of the
user's cards, **with** their clips.

Accounts are made with `create-user`; there is no sign-up. Labels already
belong to everyone who may log in (ADR 0009). The cards page (`/learn/`)
reads three routes: `GET /learn/browse`, `GET /learn/labels` and
`GET /learn/clips/:name`.

## Decision drivers

- Visitors only read. Nothing they do may change a card, a schedule or a
  label, or reach recordings and the word list.
- Whose cards are shown is an explicit choice that can be taken back
  without a new build.
- The same pages and routes serve the owner and visitors: no second copy
  of the cards page or of its store.
- Cross-site requests stay refused, as everywhere in the API.

## Options

### Option A: keep everything behind the login

- Good, because nothing changes and the clips stay private (ADR 0004).
- Bad, because visitors cannot try the app, which is what the user wants.

### Option B: separate public routes (`/learn/public/...`)

- Good, because the public surface is visible in the URL.
- Bad, because the cards page and its store would need to switch between
  two sets of URLs depending on the session: two paths for the same thing.

### Option C: the three reading routes answer visitors with a shared account

A flag `users.learn_public` (at most one account, a unique partial index)
names the account visitors see; `share-learn <email>` sets it, `--nobody`
clears it. The reading routes use `requireReader`: a logged-in user reads
their own cards, a visitor those of the shared account, and without a
shared account it is 401 as before, and the cards page then sends the
visitor to `/login`. Browse answers cards without their schedule (`due`,
`reps`, `lastReviewAt` …): when the owner learns stays private. Every other
route keeps `requireUser`.

- Good, because the cards page works unchanged for both, and the list of
  routes visitors reach is short and tested.
- Good, because sharing is switched on and off in the database, at once.
- Bad, because the clips of the shared account can be downloaded by anyone.

## Decision

Chosen: **Option C**, because it keeps visitors to reading, makes the
choice of account explicit and reversible, and needs no second copy of the
page. The header shows visitors a plain Learn link to `/learn/`; the other
learn pages still send them to `/login`.

## Consequences

- Good: visitors can try the app; the owner sees no difference.
- Bad: the clips of the shared account are public. They come from
  creators' reels (ADR 0004 kept them private for that reason). The user
  accepted this; `share-learn --nobody` takes it back at once.
- Bad: a logged-in user whose session ran out on the server sees the
  shared cards instead of an error until the page knows. Harmless while the
  owner and the shared account are the same person.
- Bad: visitors cause database reads (`ORDER BY random()` over the cards).
  Fine at today's size; the API's rate limit would be the next step.
- Follow-up: after deploying, run
  `docker compose exec api node apps/api/src/cli/share-learn.js <email>`
  once; until then the cards page sends visitors to the login.

## Links

- [ADR-0004](0004-one-private-aac-clip-per-card.md): the clips' privacy,
  relaxed here for the shared account.
- [ADR-0009](0009-labels-on-recordings-and-practice-outside-the-schedule.md):
  browsing without rating.
- `docs/learn/spec.md`
