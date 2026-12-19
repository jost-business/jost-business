# 0017. Learn SRS is granted per learner and set

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Jost
- **Scope:** `apps/api` (authorization model, admin and learn routes, migration 020), `apps/admin`, `libs/admin/*`, `apps/learn`, `libs/learn/review`, `libs/shared` (header)

## Context

Learn SRS rates cards on the FSRS schedule (ADR 0003); every learner of a set
had it (ADR 0013: `card.can_learn = learner from parent`). For now it should
not be offered: learners go through the cards, listen (ADR 0016) and look up
words, and the schedule comes later, for whom it suits. The admin should
turn it on, on the admin page, without a code change.

`can_learn` is asked by exactly the SRS page's routes: the review queue,
practice and rating. Cards, listening, Words and Wishes ask `can_view` or
`can_wish`.

## Decision drivers

- Decided where every other access is decided: in the PDP (ADR 0012), shown
  in the matrix, pushed to open tabs.
- Per person: one learner may want the schedule while another does not.
- What was learned stays, for when the schedule is on again.
- Little to build: mostly the model; the routes keep asking the PDP.

## Options

### Option A: a relation per learner and set

`set#srs_learner`, read from a flag on the membership
(`learn_set_members.srs`); `set.can_learn = srs_learner`,
`card.can_learn = can_learn from parent`. The admin page ticks Learn SRS per
set the account learns.

- Good, because it is the model's own way: a new relation with its source
  in a domain table, like `speaker` (ADR 0014).
- Good, because it is per person and per set.
- Bad, because a membership row now holds two facts.

### Option B: one switch for the whole site, as a condition

`card.can_learn = learner from parent with srs_enabled`, the condition
reading a settings row.

- Good, because it is as small: conditions exist (`route_map_absent`).
- Bad, because it is a feature flag, not a permission: it says what the site
  offers, not who may do what. At work such switches live in a flag system
  (Unleash, LaunchDarkly) in front of the PDP.
- Bad, because it cannot differ per person.

### Option C: keep it, hide the menu entry

- Good, because nothing changes in the API.
- Bad, because the page and its routes stay open to anyone who knows the
  address: hiding is not deciding.

## Decision

Chosen: **Option A**. It decides in the PDP per person and set. Rating and
the queue's card filter ask `can_learn` already; the queue and practice
routes now ask it on the set instead of `can_view`.

- `learn_set_members.srs BOOLEAN NOT NULL DEFAULT false` (migration 020):
  off for every member there is, the admin included.
- `set.can_learn` and `card.can_learn` as above. Only a learner of the set
  can have it: the flag is on the membership, so taking the set away takes
  it too. Editors edit every set but get Learn SRS only as learners.
- The review queue and practice ask `can_learn` on the set: a learner
  without it sees the set, so gets 403 (ADR 0012's rule), not an empty queue.
- The admin API takes `srs` next to `sets` and `speaks` and refuses one
  outside `sets` (400); the form offers it only for ticked sets.
- The header lists Learn SRS for an account with it in any set; the route
  guard sends one without it anywhere to the cards; the page says so when
  the language chosen is not one of them.

## Consequences

- Good: turning it on or off reaches the learner's open tabs at once
  (`access-changed`): the menu entry comes or goes, the guard runs again.
- Good: progress in `learn_progress` is kept while it is off and goes on
  where it was.
- Bad: the admin has to turn it on for themselves as well, after the deploy.
- Bad: the page itself still asks for the queue before it knows the
  decision for the chosen language; the API refuses it and the page shows
  why instead of the error. Once access changes, a refused queue is asked
  for again, so turning it on reaches an open SRS page too.
- Follow-up: when the schedule comes back for everyone, a default for new
  members can follow from this, not a new mechanism.

## Links

- [ADR 0003](0003-schedule-reviews-with-fsrs-on-the-server.md): FSRS on the server
- [ADR 0012](0012-authorization-as-relations-with-an-authzen-pdp.md): the model, the matrix, 403 vs 404
- [ADR 0013](0013-language-sets-with-per-user-progress.md): sets and per-user progress
- [ADR 0016](0016-listening-is-practice-outside-the-schedule.md): listening outside the schedule
