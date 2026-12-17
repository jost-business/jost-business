# 0003. Schedule reviews with FSRS on the server

- **Status:** Accepted; the FSRS state is per account and card since [ADR-0013](0013-language-sets-with-per-user-progress.md)
- **Date:** 2026-12-13
- **Deciders:** Jost
- **Scope:** `apps/api` (learn module), `learn_cards`, `learn_reviews`,
  `libs/learn/*`

## Context

The learning app shows each card again when the user is about to forget it
(spaced repetition). Something has to decide the next due date after every
answer. The user learns on computer and phone, so both must see the same
schedule. Offline learning is planned for slice 2 (`docs/learn/spec.md`).

## Decision drivers

- Fewer reviews for the same retention, so short daily sessions are enough.
- One schedule across devices.
- A maintained library instead of our own algorithm.
- Works offline later without changing the data model.
- Keeps enough history to tune or replace the scheduler later.

## Options

### Option A: Fixed intervals (Leitner boxes)

Right answer moves a card up a box (1, 3, 7, 14, 30 days), wrong answer back
to box 1.

- Good, because it is trivial to build and understand.
- Bad, because intervals ignore how hard a card is for this user; many
  reviews are wasted or come too late.

### Option B: SM-2 (classic Anki)

- Good, because it is well known and small enough to write ourselves.
- Bad, because it is outdated: Anki itself switched its default to FSRS, and
  SM-2 needs more reviews for the same retention.

### Option C: FSRS with `ts-fsrs` 6.x, computed on the server

FSRS (Free Spaced Repetition Scheduler) models each card with stability,
difficulty and retrievability and picks the next date for a target
retention (default 90 %). The user rates Again / Hard / Good / Easy.
`ts-fsrs` (MIT, Node ≥ 24, runs in Node and the browser) does the math. The
API rates a card in one transaction: compute the new state, update
`learn_cards`, insert into `learn_reviews`.

- Good, because it is the current standard with fewer reviews for the same
  retention, and its parameters can later be fitted to the user's own
  review log.
- Good, because the server is the single source of truth for both devices.
- Good, because `ts-fsrs` runs in the browser too, so slice 2 can compute
  offline with the same code and sync the ratings.
- Bad, because a dependency on a small open-source project; state fields
  follow its model (we store them as columns, so a switch stays possible).

### Option D: FSRS computed in the browser only

- Good, because it works offline from day one.
- Bad, because two devices produce conflicting schedules without a sync
  protocol, which is exactly the work slice 2 plans to do carefully.

## Decision

Chosen: **Option C**, because FSRS gives the best schedule for short
sessions, the server keeps one truth for computer and phone, and the same
library carries over to offline learning later.

## Consequences

- Good: the review queue is a plain query (`due <= now()`, plus up to 10 new
  cards a day).
- Good: `learn_reviews` keeps rating, time and state before/after, enough to
  fit FSRS parameters or move to another scheduler.
- Bad: rating needs the network until slice 2.
- Follow-up: add `ts-fsrs` to the root `package.json`, pin the major in the
  API module, and test the rating route against a throwaway Postgres.
- Follow-up: slice 2 needs its own ADR for offline ratings and their sync.

## Links

- `docs/learn/spec.md`
- [ADR-0009](0009-labels-on-recordings-and-practice-outside-the-schedule.md)
  dropped the daily limit of new cards and added practice rounds.
- ts-fsrs: https://github.com/open-spaced-repetition/ts-fsrs
- FSRS background: https://github.com/open-spaced-repetition/fsrs4anki/wiki
