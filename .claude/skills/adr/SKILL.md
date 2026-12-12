---
name: adr
description: Writes or updates an Architecture Decision Record in docs/adr/. Use when a decision with lasting consequences is made or about to be made (a library, a data model, a protocol, how something is stored, deployed or secured), when the user asks for an ADR, or when a new decision replaces an earlier one.
---

# Architecture Decision Records

An ADR records one decision: the situation, the options, what was chosen and
what follows from it. It is written for someone who joins in a year and asks
"why is it like this?". Short and concrete beats complete.

## When an ADR is worth it

Write one when the decision is hard to reverse, affects more than one project,
or someone could reasonably have chosen differently. Not for things CLAUDE.md
already settles or that a code comment can explain.

## Who decides

The user is the architect. You prepare the decision: options, trade-offs, a
recommendation. A new ADR starts as `Proposed`. Only set `Accepted` when the
user has said so in this conversation. Never decide on their behalf.

## Steps

1. **Collect the facts first.** Read the code, config and existing ADRs the
   decision touches (`docs/adr/`). Check claims about libraries against their
   docs or the installed version, not memory. If the problem or the
   constraints are unclear, ask before writing.
2. **Number and file.** Next free number, four digits, kebab-case title as a
   short statement of the decision:
   `docs/adr/0003-schedule-reviews-with-fsrs.md`. Numbers are never reused.
3. **Write it** from [template.md](template.md). Rules for the content:
   - At least two real options, including "do nothing / keep what we have"
     when that is one. Each with honest pros and cons.
   - Decision drivers are the criteria the options are judged by; name them
     before the options, so the choice follows from them.
   - Consequences include the bad ones and what has to be done next.
   - Name versions, numbers and limits where they matter
     ("ts-fsrs 5.x", "max 2000 px", "15 MB per upload").
   - Plain English, no filler. One to two pages.
4. **Index.** Add a line to `docs/adr/README.md` (create it from the format
   below if missing), newest last.
5. **Superseding.** A decision is never edited away. Write a new ADR, set the
   old one's status to `Superseded by [ADR-NNNN](NNNN-....md)` and link back
   from the new one. Fixing typos or adding a missing consequence is fine.
6. **Hand over.** Tell the user in a few lines what you recommend and why, and
   that it stays `Proposed` until they accept it.

## Index format (docs/adr/README.md)

```markdown
# Architecture Decision Records

Why the repo is built the way it is. How to write one: `.claude/skills/adr/`.

| ADR                                           | Decision                      | Status   |
| --------------------------------------------- | ----------------------------- | -------- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
```
