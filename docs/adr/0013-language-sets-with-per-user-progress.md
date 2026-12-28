# 0013. Language sets with per-user progress

- **Status:** Accepted; `can_learn` amended by [ADR-0017](0017-learn-srs-is-granted-per-learner-and-set.md); accounts also join and leave sets themselves since [ADR-0019](0019-learners-choose-their-own-languages.md); the header no longer shows visitors a Learn link since [ADR-0020](0020-public-pages-in-one-prerendered-app.md)
- **Date:** 2026-12-17
- **Deciders:** Jost
- **Scope:** `apps/api` (learn and admin routes, authorization model,
  migrations 014–016), `apps/admin`, `libs/admin/*`,
  `libs/models` (`LEARN_LANGUAGES`), `apps/learn` (routes),
  `libs/learn/*`, site header (`libs/shared/src/components/header-*`)

## Context

The learning app belonged to one person: every source, card and FSRS state
had a `user_id`, and each account saw only its own rows. A second account
now wants to learn German with cards the admin captures, and more learners
and languages may follow. Capturing is work (recording reels, marking words,
writing the meaning), done once per language by the admin; learning is per
person.

[ADR-0011](0011-visitors-browse-the-shared-cards.md) let visitors go through
the cards of one account flagged `learn_public`. With cards owned by a set
instead of an account, that flag has nothing left to point at. Authorization
is decided by the PDP of [ADR-0012](0012-authorization-as-relations-with-an-authzen-pdp.md).

## Decision drivers

- Capture a word once per language, not once per learner.
- Each learner's schedule stays their own: one person's rating never moves
  another's due date.
- What a learner may see follows from one fact (membership), answered by the
  same PDP as the rest of the site, also for lists.
- Today's data survives as it is: the owner keeps every due date.
- Adding a language stays a small, deliberate change.

## Options

### Option A: keep cards per account, copy them for each learner

- Good, because nothing in the data model changes.
- Bad, because every capture or fix has to be copied to every learner, and
  copies drift apart (labels, re-cut clips).

### Option B: cards belong to a language set, progress per account and card

A set is a language. Cards and recordings carry their `language`; who learns
a set is `learn_set_members`; the FSRS state moves off the card into
`learn_progress (user_id, card_id, …)`. A card without a progress row is new
for that account.

- Good, because content is captured once and every learner of the set sees
  each fix at once.
- Good, because the authorization model gets real relations: `set#learner`
  from `learn_set_members`, `card#parent` from `learn_cards.language`.
- Bad, because every learning query joins the caller's progress, and a first
  rating has to create the row without two ratings racing.

### Option C: a sets table with owners and visibility flags

- Good, because sets could be per course or per level, not only per language.
- Bad, because nothing needs that today; a language catalog in code and a
  `CHECK` in SQL say the same with less to administer.

## Decision

Chosen: **Option B**, because it is the only one that captures once and
keeps schedules apart, and its facts are exactly the relations the PDP
reads.

- **Sets are languages**: `LEARN_LANGUAGES` in `libs/models`, the same list
  in the `CHECK`s on `learn_cards`, `learn_sources` and `learn_set_members`.
  A new language is a code change plus a migration widening the `CHECK`s.
- **Model** (in OpenFGA's DSL, kept as data in `apps/api/src/app/authz/model.ts`):

  ```
  type set
    relations
      define parent: [site]
      define learner: [user]          # learn_set_members
      define editor: admin from parent
      define can_view: learner or editor
      define can_choose: learner or editor
      define can_capture: editor
  type source
    relations
      define parent: [set]            # learn_sources.language
      define can_edit: editor from parent
  type card
    relations
      define parent: [set]            # learn_cards.language
      define can_view: can_view from parent
      define can_learn: learner from parent
      define can_edit: editor from parent
  ```

- **The admin edits every set but learns only the sets they are a member of.**
  Learners see Cards, Learn SRS, practice and Words of their sets and change
  nothing; Capture is for editors.
- **Lists are filtered per card in SQL** (`pdp.filter(…, 'can_learn' |
'can_view', 'card', c.id)`), so the queue, practice, browse and words show
  only what the caller may see. A single card of another set answers 404; a
  card the caller sees but may not change, 403.
- **Ratings** write the rater's `learn_progress` row and a `learn_reviews`
  row with their `user_id`. A first rating inserts the new-card state with
  `ON CONFLICT DO NOTHING` before locking it, so two first ratings at once
  take turns instead of both starting from new.
- **Migration 014**, in one transaction: progress rows from the FSRS columns
  of every card already rated, for its owner, due dates unchanged; owners
  become learners of Darija; reviews get their owner's `user_id`; cards and
  recordings lose `user_id` and the FSRS columns; `users.learn_public` goes.
- **No more visitors in the learning app.** This supersedes
  [ADR-0011](0011-visitors-browse-the-shared-cards.md): every page and route
  needs a login, `share-learn` and `requireReader` are gone. The header still
  lists Learn for visitors; the app sends them to the login page. Clips are
  private again as [ADR-0004](0004-one-private-aac-clip-per-card.md) decided:
  a clip is served only with `can_view` on its card.
- **FSRS state is per account** now, not per card
  ([ADR-0003](0003-schedule-reviews-with-fsrs-on-the-server.md) is otherwise
  unchanged).
- **Labels stay shared** across sets (ADR 0010); only admins change them.
- **Learn pages read decisions from the site's `AccessStore`**, as they
  read the session from `AuthStore`: a shared store of the site, not learn
  state, so it is the one exception to ADR 0006's events-only rule. Its
  questions are asked once per account and batched for every app.
- **One language switch for the whole learn app**, shown only to accounts
  with more than one set to choose (the admin chooses among all sets). Cards,
  Learn SRS, Words and Capture show the chosen language, and new recordings
  go into it. The choice is remembered per account (`users.learn_language`),
  so the app starts there on every device; without one, or for a set the
  account left, the first set of the catalog it may choose counts.
  `PUT /learn/language/:language` stores it, with `can_choose` on that set
  decided by the PEP; the app dispatches `[Language Switch] Language
Chosen`, and once the API has saved it the open page loads again (the
  marking page goes back to the list, its recording being of the other
  language); pages not open load when they open.
- **The set is in the path**: lists and capture are
  `/learn/sets/:language/{browse,words,review-queue,practice,sources,cards}`,
  declared `authorize('set', 'can_view' | 'can_capture', { param: 'language' })`;
  a card is cut at `POST /learn/sources/:id/cards`, into the recording's set,
  with `can_edit` on that recording. The app's marking page names the set
  too (`/learn/capture/:language/:sourceId`): a recording opens in its own
  set, whichever language is chosen. The stored choice only says where the
  app starts, so a request means the same from every tab, and the PEP only
  knows ids the request names. The first build read the set from the stored
  choice through a resolver in the PEP; two tabs then disagreed about what
  they showed, so it went.
- **Label filters offer the labels the chosen language's cards use**
  (`labelIds` in `GET /learn/languages`); labelling offers all of them. A
  filter drops the labels it does not offer, from an address and after a
  switch, so it never filters by a label it hides.
- **Accounts are deactivated, not deleted** (`users.disabled_at`, migration
  `016`): the session check refuses a deactivated account at once and its
  sessions are deleted; the login page says so only after the right
  password. Reactivating gives back everything. The site always keeps one
  active admin: a change that could take one away locks the admin rows
  first (`SELECT … FOR UPDATE`), so two admins deactivating each other at
  once take turns instead of both passing the check. `users.last_login_at`
  is noted at every login, for the admin's overview.
- **The admin app** (`apps/admin` at `/admin/`, its own container; `libs/admin/*`)
  manages accounts through `/admin/accounts…`: create one with a first
  password and its sets, change its name, admin role and sets, set a new
  password (which ends its sessions), deactivate and reactivate it. Deleting
  is for the `delete-user` CLI only. Assigning a set keeps when and by whom
  existing memberships were made; taking one away keeps the progress in it.
- **A learner's progress** (`GET /admin/accounts/:id/progress`) is computed
  from `learn_progress` and `learn_reviews` per set: new / learning /
  learned / due today, reviews in the last 7 days, the five words with the
  most lapses, last learned, the streak of days, and time spent: ratings
  less than 5 minutes apart form one session, and the sessions' spans are
  summed. Nothing is tracked in the browser. Days count in the site's time
  zone (Europe/Zurich).
- **Each language has its own scene** behind the pages (`data-language` on
  `body`); a language without a picture shows the plain paper.

## Consequences

- Good: one capture serves every learner of the language; each learner's
  schedule and review log are theirs, and the review log is ready for
  per-learner statistics.
- Good: a learner's view is one rule in the model, tested through the
  permission matrix (`apps/api/src/app/authz/matrix.ts`) for visitors,
  accounts outside the set, learners and the admin.
- Bad: deleting an account no longer deletes cards; they belong to the set.
  Their progress and reviews go with the account.
- Bad: the per-card filter runs a small subquery per row. Fine for hundreds
  of cards; with many thousands, the list queries would join
  `learn_set_members` directly instead.
- Bad: the Words page shows "Labels" only to editors by asking `can_capture`
  on the set once, not `can_edit` per card: the same rule today (both are the
  set's editor), but it has to change with the model if card editing ever
  differs per card.
- Bad: every page waits for `GET /learn/languages` before it asks for its
  cards, one round trip more on the first page; later pages have the
  language already.
- Bad: the page addresses (`/learn/`, `/learn/words`) do not name the
  language; a bookmark opens the language the account last chose.
- Bad: time spent leaves out the time before a session's first rating and
  after its last, and the time spent just browsing; it is a lower bound.
- Bad: days are the site's (Europe/Zurich); a learner far away sees a
  streak counted by Swiss midnights.
- Follow-up: a German scene picture (`apps/learn/src/backgrounds/`) once
  there is one.

## Links

- [ADR-0003](0003-schedule-reviews-with-fsrs-on-the-server.md): FSRS on the
  server; its state is per account now.
- [ADR-0004](0004-one-private-aac-clip-per-card.md): private clips, again
  without exception.
- [ADR-0011](0011-visitors-browse-the-shared-cards.md): superseded.
- [ADR-0012](0012-authorization-as-relations-with-an-authzen-pdp.md): the PDP
  and the permission matrix.
- `docs/learn/spec.md`
