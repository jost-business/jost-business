# 0001. Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-12-13
- **Deciders:** Jost
- **Scope:** the whole repo

## Context

The repo grows: several Angular apps, an API, Postgres, a server setup, and
next a language learning app with offline sync and audio. Many choices are
made in conversation with Claude and end up only in commit messages or chat
history, where nobody, human or AI, finds them again. Claude starts every
session without memory of earlier ones; what it should know has to be in the
repo.

## Decision drivers

- Someone new (or a new Claude session) can find out why something is built
  the way it is, without asking.
- Little effort per decision, so it is actually done.
- Lives next to the code and is reviewed like code.

## Options

### Option A: Keep it in commit messages and CLAUDE.md

- Good, because there is nothing new to maintain.
- Bad, because commit messages are hard to find later and CLAUDE.md holds
  rules, not the reasons and the options that were rejected.

### Option B: ADRs as Markdown in `docs/adr/`

- Good, because each decision has one place, with its options and
  consequences, versioned with the code.
- Good, because a Claude skill (`.claude/skills/adr/`) writes them in a fixed
  format, so the effort per decision is small.
- Bad, because they can go stale if a decision changes without a new ADR.

### Option C: A wiki outside the repo

- Good, because non-developers can read and edit it easily.
- Bad, because it drifts away from the code and Claude does not see it without
  an extra integration.

## Decision

Chosen: **Option B**, because it keeps the reasons next to the code with the
least effort and Claude can read and write them in every session.

## Consequences

- Good: decisions and the options that lost are traceable.
- Bad: one more thing to keep up; a replaced decision needs a new ADR that
  supersedes the old one, never a silent edit.
- Follow-up: CLAUDE.md points to `docs/adr/`; the learning app's decisions
  (scheduling, offline sync, audio storage, Darija script) get ADRs in its
  specification phase.

## Links

- Michael Nygard, "Documenting Architecture Decisions" (2011), the origin of
  the format.
- MADR (Markdown Architectural Decision Records), the template this one
  follows loosely.
