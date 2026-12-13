# 0006. Learn app state through SignalStore events

- **Status:** Accepted
- **Date:** 2026-12-13
- **Deciders:** Jost
- **Scope:** `libs/learn/*`, `apps/learn`; not travel or the other apps

## Context

Stores in this repo are NgRx SignalStores whose methods return cold
Observables the calling component subscribes to (`TripsStore` in
`libs/shared`). The learning app is about to get its stores. In it, one user
action will soon matter to several parts: rating a card updates the review
queue, later the daily goal and streak, and in slice 2 an offline queue that
syncs ratings. NgRx 22 ships a stable Events plugin for SignalStore
(`@ngrx/signals/events`: `eventGroup`, `injectDispatch`, `withReducer`,
`withEventHandlers`). The repo exists to learn approaches that can be taken
into larger projects at work.

## Decision drivers

- A user action can be handled by several stores without the component
  knowing them (queue, streak, offline sync).
- One direction of data flow that can be followed and tested piece by piece.
- What is learned carries over to larger Angular codebases at work.
- Stable APIs only.
- Little ceremony where it brings nothing.

## Options

### Option A: `withMethods`, as in `TripsStore`

The component calls `store.rate(id, 3)` and subscribes to the Observable.

- Good, because it is little code and "go to definition" leads straight to
  what happens.
- Good, because the component gets the result directly (navigate, show an
  error).
- Bad, because `rate()` has to know every consequence of a rating; each new
  one (streak, offline queue) changes the method.
- Bad, because data flows both ways, so state changes are harder to follow.

### Option B: Events plugin

Components dispatch what happened (`[Review Page] Card Rated`). Reducers
(`withReducer`) change state as pure functions; event handlers
(`withEventHandlers`) do the side effects (HTTP) and dispatch the outcome as
events (`[Learn API] Card Rated` / `Rating Failed`).

- Good, because a new consequence is a new handler or reducer, in any store;
  the component and the other stores stay as they are.
- Good, because data flows one way and every change has a named event:
  readable as a log, and a natural basis for queuing ratings offline.
- Good, because reducers are pure functions, simple to test.
- Good, because it is the model of classic NgRx (actions, reducers,
  effects) in lighter form, so it carries over to teams that use or replace
  NgRx Store.
- Bad, because more code per feature (event groups, reducer, handlers).
- Bad, because of indirection: who handles an event is found by search, not
  by "go to definition".
- Bad, because a component does not get a result back; it reads outcomes
  from store state (`saving()`, `error()`).

### Option C: Classic NgRx Store

- Bad, because it adds a second state library next to SignalStore, with
  more boilerplate than Option B and no gain for this app.

## Decision

Chosen: **Option B for the learning app only.** Every user interaction in
it (a click on a card, rate, show answer, save, delete, open a page) is an
event; the components hold no store logic. Travel and the other apps keep
Option A for now, so both patterns can be compared on real code; whether
travel moves over is decided after slice 1.

## Consequences

- Good: rating, streak and offline sync can grow as separate handlers.
- Good: reducers and handlers are tested on their own; components only
  dispatch and read signals.
- Bad: two store patterns in the repo until the comparison is decided; the
  `scope:learn` boundary keeps them apart.
- Bad: more files per feature than with methods.
- In the learn stores, loading also runs through events: a page dispatches
  `opened`, a handler loads with `HttpClient` and dispatches `loaded` or
  `loadFailed`. `httpResource` is not used there, so all state changes go
  through reducers.
- Events are named from the source's view, past tense: `[Review Page] Card
Rated`, `[Learn API] Card Rated`, never commands like `rateCard`.
- Follow-up: CLAUDE.md states the rule for `libs/learn/*`; revisit after
  slice 1 with a new ADR if travel should follow.

## Links

- [ADR-0002](0002-learning-app-as-own-pwa-at-learn.md),
  [ADR-0003](0003-schedule-reviews-with-fsrs-on-the-server.md)
- NgRx SignalStore Events: https://ngrx.io/guide/signals/signal-store/events
