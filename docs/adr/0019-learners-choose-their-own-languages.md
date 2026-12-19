# 0019. Learners choose their own languages, on a settings page

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Jost
- **Scope:** `apps/api` (learn routes, authorization model `set#can_join`),
  `libs/models` (`LearnLanguagesDto.learns`), `libs/learn/settings` (new,
  `/learn/settings`), `libs/learn/state` (language and offline stores),
  `libs/learn/ui` (language choice, offline panel), `libs/learn/review`
  (cards page), site header (`libs/shared/src/components/header-*`)

## Context

Since [ADR-0013](0013-language-sets-with-per-user-progress.md) only the admin
assigns the language sets an account learns, on the admin page. With German
next to Darija, a learner who wants the other language has to ask. The
"Save for offline" button of [ADR-0018](0018-offline-cards-in-indexeddb-read-through-an-interceptor.md)
sits on the cards page and saves only the chosen language, so it takes
switching languages to save each one, and it takes room on the page used
most. Every account is meant to learn at least one language.

## Decision drivers

- A learner picks up or drops a language without asking the admin.
- The admin keeps the overview: sees each account's languages, presets and
  changes them, and still alone grants Learn SRS ([ADR-0017](0017-learn-srs-is-granted-per-learner-and-set.md))
  and speakers ([ADR-0014](0014-word-wishes-recorded-by-a-speaker-of-the-set.md)).
- Account-wide settings in one place, not spread over learn pages.
- One source of truth for membership: what the PDP reads ([ADR-0012](0012-authorization-as-relations-with-an-authzen-pdp.md)).

## Options

### Option A: keep admin-only assignment

- Good, because nothing changes.
- Bad, because every new language needs the admin, for something that
  grants no more than learning cards everyone may learn.

### Option B: self-enrollment the admin must allow per account

- Good, because the admin could lock an account's languages.
- Bad, because a second flag to manage for no case anyone has: every
  language is open to every account.

### Option C: every account joins and leaves languages itself (chosen)

A new permission `set#can_join: [user:*]`: every logged-in account. `PUT`
and `DELETE /learn/sets/:language/membership` add or remove the caller's
own `learn_set_members` row (`assigned_by` is the account itself); the last
one cannot be removed (409 "Keep at least one language", checked under
`SELECT … FOR UPDATE` so two tabs cannot leave the last two at once). Both
send `access-changed` to the account's open tabs and answer the languages
again, now with `learns`, the sets the account is a member of (the admin
may choose more: they edit every set).

- Good, because it is one row in the matrix, one relation already read from
  the domain table, and the admin page shows the same rows it always did.
- Bad, because the admin is not asked: fine while every language is open to
  everyone.

## Decision

Chosen: **Option C**. A settings page at `/learn/settings` (the learn app,
which owns these settings; linked as "Settings" in the site header for
every logged-in account, before Logout) has two parts:

- **Languages**: a checkbox per catalog language. A box changes once the
  API saved it; the last language learned is disabled with a hint. The
  language switch on the learn pages stays and chooses among them.
- **Offline**: "Save for offline" per language the account may choose (an
  editor who learns none saves too), one at a time, replacing the button on
  the cards page. Leaving a language while it is saved stops the save and
  removes what it wrote.

The switch above the learn pages is not shown on the settings page, where
the languages are chosen. Open learn tabs load the languages again when the account's stream says
`access-changed` (or reconnects), so a language left in one tab goes from
the switch, the settings and the device in the others.

## Consequences

- Good: a learner adds German alone; the admin sees it on the admin page
  and can still change it there.
- Good: every learned language can be saved for offline use without
  switching to it first.
- Bad: leaving a language drops its membership row and with it the Learn
  SRS grant on it (a column of that row, ADR 0017); joining again does not
  bring it back, the admin grants it again. Progress stays.
- Bad: "at least one language" holds for what an account does itself, not
  for the admin page: admin-only accounts that learn nothing exist, and the
  admin may take every set away.
- Follow-up: if a language is ever meant for some accounts only, it needs
  a relation in place of `[user:*]` (Option B or an invitation).

## Links

- [ADR-0013](0013-language-sets-with-per-user-progress.md): sets assigned by the admin; this adds self-enrollment.
- [ADR-0017](0017-learn-srs-is-granted-per-learner-and-set.md): Learn SRS stays an admin grant.
- [ADR-0018](0018-offline-cards-in-indexeddb-read-through-an-interceptor.md): saving moves to the settings page.
