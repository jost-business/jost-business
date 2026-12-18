# 0008. Let go of a recording's sound once it is done

- **Status:** Accepted
- **Date:** 2026-12-13
- **Deciders:** Jost
- **Scope:** `apps/api` (learn routes, migration `009`), `libs/learn/*`,
  `libs/models`

## Context

[ADR-0004](0004-one-private-aac-clip-per-card.md) keeps every recording's
sound (`sources/<id>.m4a`, AAC 96 kbit/s) so that a card's range can be cut
again later. After marking, though, the recording is rarely needed again,
and it is most of the space: about 0.7 MB per minute against 15–20 KB per
clip. 100 one-minute reels are about 70 MB of recordings and 10 MB of clips
for 500 cards. The server's disk is limited, and more languages will follow.

Deleting a recording already keeps its cards and their clips, but it also
deletes its title, reel link and creator. The spec stores the link and the
creator because the sound belongs to the reel's creators.

## Decision drivers

- Free the space of recordings nobody marks any more.
- Keep where each card's sound comes from (reel link, creator).
- The user decides when a recording is finished; nothing goes behind their back.
- Cards keep playing exactly as before.

## Options

### Option A: Keep everything, delete by hand

What exists: Delete removes the recording with its sound.

- Good, because nothing has to be built.
- Bad, because the reel link and creator go with it.

### Option B: Mark a recording done, which deletes only its sound

`POST /learn/sources/:id/done` deletes the sound file and sets `done_at`;
title, reel link, creator and the cards' link to it stay.

- Good, because the space is freed and the origin of every card stays.
- Good, because it is the user's explicit step, at the end of marking.
- Bad, because ranges of its cards can no longer change and no more words
  can be marked in it; a wrong cut means recording the reel again.

### Option C: Delete the sound automatically after a while

E.g. 30 days after the last card was made from it.

- Good, because no step is needed.
- Bad, because the sound goes without the user noticing, also when they
  meant to come back; it needs a scheduled job.

## Decision

Chosen: **Option B**, because it frees the space while keeping the reel link
and creator with the cards, and only when the user says the recording is done.

## Consequences

- Good: a done recording costs a row; its cards keep their clips.
- Bad: no re-cut and no more cards from a done recording: the API answers
  409, and its sound 410 Gone. The app says so before the user confirms.
- `learn_sources.audio_file` may be null; `done_at` is set exactly when it is
  (check constraint). Done twice changes nothing.
- Amends ADR-0004 where it says the source stays so a range can be re-cut:
  that holds until the recording is done.
- Since [ADR-0015](0015-recordings-are-only-material-for-cards.md) a
  recording has no title, reel link or creator: a done recording keeps only
  its cards' link to it.

## Links

- [ADR-0004](0004-one-private-aac-clip-per-card.md)
- `docs/learn/spec.md`
