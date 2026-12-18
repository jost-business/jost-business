# 0015. Recordings are only material for cards

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Jost
- **Scope:** `apps/api` (learn routes, migration `019`), `libs/models`,
  `libs/learn/*`, `apps/learn-e2e`

## Context

A recording (`learn_sources`) carried a title, a reel link and a creator,
entered when it was uploaded and kept after its sound was deleted
([ADR-0008](0008-let-go-of-a-recordings-sound-once-it-is-done.md)), so the
cards could tell where their sound came from
([ADR-0004](0004-one-private-aac-clip-per-card.md)).

In use, the link and the creator were never filled in. Recordings now also
come from the microphone and from tabs, which have neither, and the title
was mostly the generated `tab-recording-2026-12-18-2341`. What the learner
wants is the card: its clip, its words and its labels. The recording only
matters while words are marked in it.

## Decision drivers

- Nothing to fill in that nobody uses: a recording is uploaded in one tap.
- The card holds everything that counts; a recording needs no identity of
  its own beyond telling one from another in the list.
- The audio stays private behind the login (ADR 0004), whatever is stored
  about its origin.

## Options

### Option A: keep the fields, hide them in the form

- Good, because nothing is lost should attribution matter one day.
- Bad, because columns, schemas and tests that nobody fills stay to be
  maintained, and the list keeps showing generated titles.

### Option B: drop title, reel link and creator; name a recording by when it was made

- Good, because upload is one tap and the model says what matters.
- Good, because the date and time tell recordings apart well enough, and
  never need typing.
- Bad, because where a card's sound came from is no longer recorded; and
  Words can no longer be searched by a recording's title.

## Decision

Chosen: **Option B**, as the user decided: a recording is the material its
cards are cut from, nothing more.

- Migration `019` drops `title`, `reel_url` and `creator` from
  `learn_sources`, with any values in them.
- Upload takes the file alone; text fields an older app version still sends
  are ignored, so a tab that has not updated yet can still upload.
  `PATCH /learn/sources/:id`, which only changed these fields, is gone.
- The Capture list, the marking page and their dialogs name a recording by
  its date and time ("Recording of 18 Dec 2026, 23:41"), with its length.
- Words no longer carry `sourceTitle`; editors get a "Recording" link on a
  word to cut its clip again.

## Consequences

- Good: Capture is record (or choose), upload, mark words; nothing to fill in.
- Bad: ADR 0004's "the source link and creator are stored" and ADR 0008's
  driver "keep where each card's sound comes from" no longer hold. The
  audio stays private, so the creators' sound is still not published.
- Bad: two recordings made in the same minute look alike in the list; their
  length and card count tell them apart.

## Links

- [ADR-0004](0004-one-private-aac-clip-per-card.md): private clips; its
  attribution consequence ends here.
- [ADR-0008](0008-let-go-of-a-recordings-sound-once-it-is-done.md): the
  sound goes when done; what was kept with it is now only the cards' link.
