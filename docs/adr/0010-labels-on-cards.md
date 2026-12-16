# 0010. Labels on cards

- **Status:** Accepted
- **Date:** 2026-12-16
- **Deciders:** Jost
- **Scope:** `apps/api` (migration `011_learn_card_labels.sql`,
  `routes/learn.ts`), `libs/models`, `libs/learn/*`
- **Supersedes:** the labels-on-recordings part of
  [ADR-0009](0009-labels-on-recordings-and-practice-outside-the-schedule.md)

## Context

ADR 0009 put labels on recordings, on the assumption that a reel is about
one situation. In use, one Instagram reel often holds words of different
topics: a greeting, a price, a dish. A word then can only be found under the
labels of its whole reel, and learning a topic brings words that do not
belong to it.

ADR 0009 listed "labels on single cards" as a follow-up for exactly this
case. The schedule part of ADR 0009 (no daily limit, practice outside FSRS)
is not touched.

## Decision drivers

- Each word can be filed under the topics it belongs to.
- Labelling the words of a reel stays quick when they do share a topic.
- Recordings, cards and their sound stay untouched. The links between
  recordings and labels need not be kept: there is one label in use, and
  the user sets it again on the cards (decided 2026-12-16).
- Filtering stays one indexed `IN (SELECT …)`; renaming a label stays one row.
- One place where labels live, so there is never a question which one wins.

## Options

### Option A: keep labels on recordings

- Good, because nothing changes.
- Bad, because a mixed reel files every word wrongly: the problem stays.

### Option B: labels on recordings and on cards, a card gets both

- Good, because one action still labels a whole reel.
- Bad, because a card cannot drop a label its recording has: the mixed reel
  needs its labels taken off the recording and put on each card anyway.
- Bad, because two places to look when asking "why is this word here?".

### Option C: labels only on cards, the recording's button labels all its cards (chosen)

`learn_card_labels (card_id, label_id)` replaces `learn_source_labels`. A
recording shows the labels of its cards, worked out on read. Its Labels
button adds or removes a label on every card of the recording at once.

- Good, because each word is filed on its own, and one action still labels
  a reel whose words share a topic.
- Good, because the filter is the same query on a different table.
- Bad, because a card made later does not get the labels "of its reel" by
  itself; the capture form starts with the labels of the card made last, so
  a reel of one topic still needs a single choice.
- Bad, because a recording's labels are a union worked out per request (a
  sub-select per recording; one user has a few hundred cards, so it does not
  matter).

## Decision

Chosen: **Option C**. Labels sit only on cards. They are set when a card is
captured, per word on `/learn/words`, and for all cards of a recording on
the capture page.

Details:

- Migration `011` creates `learn_card_labels` and drops
  `learn_source_labels` without copying it. The labels themselves stay.
- Every card answer carries its `labelIds`; a recording's `labelIds` are
  those any of its cards has.
- `POST /learn/cards` and `PATCH /learn/cards/:id` take `labelIds` (the
  whole set); an unknown label is a 400 and nothing is saved.
- `PATCH /learn/sources/:id/card-labels { add, remove }` replaces
  `PUT /learn/sources/:id/labels`. It sends only what the user changed, so a
  label some cards have and the user left alone stays on exactly those.
  The dialog shows such a label half ticked (native `indeterminate`).
- A recording with no cards has no Labels button: there is nothing to label.

## Consequences

- Good: learning, browsing and the word list filter by the word's own
  labels.
- Good: deleting a label still only removes links; cards stay.
- Bad: the capture list filters recordings by the labels of their cards, so
  a recording with no cards yet is only in the unfiltered list.
- Bad: after the deploy no card has a label; the user labels them again.
- Bad: the old route is gone; an app version still open from before the
  deploy gets a 404 when it labels a recording, until it reloads.
- Follow-up: slice 2 (offline) caches the labels per card.

## Links

- [ADR-0009](0009-labels-on-recordings-and-practice-outside-the-schedule.md):
  where labels started; its schedule part still holds.
- [ADR-0006](0006-learn-app-state-through-signalstore-events.md): the label
  events follow it.
- `docs/learn/spec.md`
