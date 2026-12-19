# 0016. Listening is practice outside the schedule

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Jost
- **Scope:** `libs/learn/state` (`ListenStore`, `listen-round`),
  `libs/learn/review` (Cards page), `libs/learn/ui` (`answer-choices`),
  `apps/learn-e2e`

## Context

Until now a card was learned one way: hear and see the word, guess its
meaning, turn the card over. Recognising a word by ear alone is a skill of
its own, and the one that counts when someone speaks. The first new exercise
type plays a card's clip with the word hidden and offers four meanings to
choose from.

Rating with FSRS ([ADR-0003](0003-schedule-reviews-with-fsrs-on-the-server.md)) keeps one
state per user and card ([ADR-0013](0013-language-sets-with-per-user-progress.md)).
Practice outside that schedule already exists: the Cards page and practice
rounds change nothing ([ADR-0009](0009-labels-on-recordings-and-practice-outside-the-schedule.md)).

## Decision drivers

- The schedule stays honest: a rating says how well the card was known by
  the way it is reviewed. A pick among four can be a lucky guess.
- Little to build and nothing to migrate for a first exercise type, so it is
  in use soon and shows whether it helps.
- Room for later: more exercise types (type the answer, build the sentence)
  and their own schedules, without undoing this.

## Options

### Option A: practice without rating, nothing kept (chosen)

A second way through the Cards page; the round lives in the browser.

- Good, because the FSRS state means what it meant, and no table changes.
- Good, because the wrong meanings come from the cards the browser has, so
  the API is unchanged.
- Bad, because nothing tells the schedule or the progress page that a word
  is known by ear, or which words are mixed up.

### Option B: a schedule per card and exercise type

Like note types in Anki: each card gets one FSRS state per exercise type
(`learn_progress` keyed by user, card and type), so listening has its own
due dates.

- Good, because each skill is scheduled by itself, and the model also
  carries variants and the reverse direction later.
- Bad, because the progress table, the queue, the rating route and the
  progress page all change, and a pick among four needs its own mapping to
  Again / Hard / Good / Easy.

### Option C: listening rates the card's one FSRS state

- Good, because nothing new is stored.
- Bad, because one state then mixes two skills, and a lucky pick counts as
  Good.

## Decision

Chosen: **Option A**, as the user decided.

- The Cards page (`/learn/`) has two ways, Flip and Listen, as links in the
  address (`?mode=listen`); the labels stay when switching.
- Listen loads every card of the chosen language once (`GET
/learn/sets/:language/browse` without labels). It asks the cards of the
  chosen labels; the wrong meanings come from all, those of cards sharing a
  label with the asked one first, then the rest of the language.
- Meanings that differ only in case or spaces count as one; a language with
  fewer than four meanings gets an explanation instead of questions.
- The order and the wrong meanings are drawn with an injected random source
  (`LISTEN_RANDOM`), so the reducers stay pure and the tests know the order.
- A wrong answer shows the right meaning and the word, plays the clip again
  and brings the card back at the end of the round, its meanings one place
  on. The round ends with how many were right the first time.
- A question can be skipped (Skip, →, or a swipe to the left): it does not
  come again and is not counted.
- Previous, ← or a swipe to the right go back to look at the questions
  passed, as they were answered (or with their meaning, when skipped);
  they take no new answer, so the count stays what it was.
- Nothing is sent or stored.

## Consequences

- Good: a new skill to practise with no change to the API or the database.
- Bad: the progress page does not see listening; whether Mina knows a word
  by ear only shows while she listens.
- Next: if listening proves itself, Option B is the way to its own schedule
  and to results on the progress page; this ADR is then superseded.

## Links

- [ADR-0003](0003-schedule-reviews-with-fsrs-on-the-server.md): FSRS on the server.
- [ADR-0006](0006-learn-app-state-through-signalstore-events.md): the store
  is events only.
- [ADR-0009](0009-labels-on-recordings-and-practice-outside-the-schedule.md):
  practice that leaves the schedule alone.
- [ADR-0013](0013-language-sets-with-per-user-progress.md): one FSRS state
  per user and card.
