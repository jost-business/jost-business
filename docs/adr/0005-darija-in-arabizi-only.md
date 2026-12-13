# 0005. Darija in Arabizi only

- **Status:** Accepted
- **Date:** 2026-12-13
- **Deciders:** Jost
- **Scope:** `learn_cards`, `@jost/models` (learn types), `libs/learn/*`

## Context

Moroccan Arabic (Darija) has no standard spelling. Native speakers write it
in Arabic script or, very often online, in Arabizi: Latin letters with digits
for sounds Latin lacks (`3afak`, `bzzaf`, `smahli`, `7ta`). The reels the
user learns from show words in Arabizi. The user does not read Arabic script.
A card needs a front field for the Darija word or sentence.

## Decision drivers

- The user can read and type every card without help.
- Matches the sources the cards are built from.
- Simple data model and input (plain keyboard on computer and phone).
- Leaves room to add a script later without breaking cards.

## Options

### Option A: Arabizi only

- Good, because it is what the user reads and what the reels show.
- Good, because one text field, typed on any keyboard.
- Bad, because spellings vary (`smahli`, `sma7li`); no search across
  variants.
- Bad, because the user does not learn the Arabic script.

### Option B: Arabic script and Arabizi

- Good, because it is closer to written Arabic and to Modern Standard Arabic.
- Bad, because the user cannot check or type Arabic script now; the field
  would stay empty or be copied blindly.
- Bad, because right-to-left text in inputs and cards adds UI work.

### Option C: Arabic script only

- Bad, because the user cannot read it; the cards would be unusable.

## Decision

Chosen: **Option A**, because cards must be readable and writable by the
user today, and the sources use Arabizi. Pronunciation comes from the audio
clip, not from the spelling.

## Consequences

- Good: one `front` text field, no RTL handling.
- Bad: inconsistent spellings stay as the user types them; the clip is the
  reference for pronunciation.
- Follow-up: if Arabic script is wanted later, add a nullable column in a new
  migration and supersede this ADR.

## Links

- `docs/learn/spec.md`
