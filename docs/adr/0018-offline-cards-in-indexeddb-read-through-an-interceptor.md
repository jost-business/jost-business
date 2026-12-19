# 0018. Offline cards: IndexedDB and Cache Storage, read through an interceptor

- **Status:** Accepted
- **Date:** 2026-12-19
- **Deciders:** Jost
- **Scope:** `apps/learn` (interceptor, service worker config, offline notice), `libs/learn/state` (offline store, storage, `playClip`), `libs/learn/ui` (offline panel), `libs/learn/review` (cards page; since [ADR-0019](0019-learners-choose-their-own-languages.md) the settings page, `libs/learn/settings`), `libs/shared` (session and access remembered on the device, logout)

## Context

The learn app is online only (ADR 0002): the Angular service worker caches
the app shell, every card, label and clip comes from the API. On a plane
nothing loads: the header (`/components/header/main.js`, outside the app)
is missing, `/auth/session` fails so `authGuard` sends to the login page,
and the cards and clips are plain API requests without a cache.

The first offline version is for going through the cards without a
connection: Cards (Flip), Listen (ADR 0016) and Words, with the clips, on
iPhone and Android. Nothing is rated offline: Learn SRS (FSRS, ADR 0003)
stays online, and so do capture, wishes, record and the language switch.

A set has a few hundred cards; a clip is an AAC file of a few kB to some
10 kB (ADR 0004), so a set with clips is a few MB.

## Decision drivers

- Works on Safari (iPhone) and Chrome (Android), installed or in the browser.
- Saved on purpose, for a chosen language, with a visible state: the user
  must know before boarding that the cards are on the phone.
- The stores and the events-only rule (ADR 0006) stay as they are: no
  offline branch in every store.
- The clips are behind the login (ADR 0004); a copy on the device must not
  reach the next person on it.
- A base for slice 2, ratings queued offline.

## Options

### Option A: only the service worker's data groups

Add the API's reads and the clips to `dataGroups` in `ngsw-config.json`
(strategy freshness), so whatever was loaded online is answered from the
cache offline.

- Good, because it is configuration only.
- Bad, because only what was looked at online is there: a card never shown,
  a clip never played, a label filter never used is missing on the plane.
- Bad, because there is no "saved" state to show, and the browser may drop
  the cache at any time.
- Bad, because the service worker runs only in the production build: not
  testable in the unit tests or the e2e dev server.

### Option B: the app saves a set itself, IndexedDB and Cache Storage (chosen)

A "Save for offline" button on the cards page fetches the chosen language's
lists (languages, labels, all cards, words) into IndexedDB (`jost-learn`,
one entry per language) and its clips into Cache Storage (`learn-clips`).
An `HttpInterceptor` answers the four reads from IndexedDB when a request
gets no answer at all (status 0); label filter and shuffle run there as on
the API. `playClip` takes the clip from the cache when the browser is
offline, or when its URL fails online (Wi-Fi without internet), and plays
it from a blob URL.

- Good, because the whole set is there, saved on purpose, with a date and a
  count the page shows.
- Good, because the stores do not change: they get the same answers, from
  wherever.
- Good, because it runs without the service worker, so unit and e2e tests
  cover it.
- Bad, because the app now holds a second copy of what the API answers and
  must clear it (logout, access lost).

### Option C: an own service worker with Workbox instead of ngsw

Replace the Angular service worker with a Workbox one that precaches the
set's API answers and clips.

- Good, because offline logic sits in one place, below the app.
- Bad, because it drops the Angular service worker and its update flow
  (`SwUpdate`, the update notice) for a hand-built one.
- Bad, because Safari asks for audio in byte ranges, which a cached
  response needs extra code (range requests plugin) to answer.

## Decision

Chosen: **Option B**, because it saves the whole set on purpose and shows
it, keeps the stores and ADR 0006 as they are, and is tested without a
production build. The clips play from blob URLs, which Safari plays without
range requests.

Details:

- **Past the service worker.** The requests to the API carry the
  `ngsw-bypass` header (the learn interceptor for the app's requests, the
  shared stores for session and access) or, for the account's event stream
  (`EventSource` takes no headers), the `ngsw-bypass` query parameter. The
  Angular service worker answers a request it cannot fetch with its own
  `504 Gateway Timeout`, which cannot be told from nginx's 504 for a slow
  API; past it, a request without a connection fails with status 0. The
  worker never cached the API anyway. The clips' `<audio>` requests still
  go through it; their 504 makes `playClip` fall back to the saved clip.

- **Session and access offline.** The shared `AuthStore` and `AccessStore`
  (also in the header element) remember on the device what the API last
  said: the account (id and name, no e-mail address) and the PDP's answers
  (`localStorage`, `jost.offline.*`). Only when a request gets no answer at
  all do they use it; a refusal (401, 429, 502) never counts as offline.
  It is trusted for **30 days**, as long as a session lasts on the server.
  It only decides what a page shows: the API decides every request.
- **Logout forgets everything**: the remembered answers, the IndexedDB
  database and the clip cache, so the next person on the device sees none
  of it. Without a connection the device forgets all the same and the
  header says so; the session on the server then lasts until it is ended
  there. Forgetting is announced on a `BroadcastChannel` to the other apps
  of the page (the header is its own app) and other tabs: a save in
  progress stops, and what it still wrote is cleared again. A session that
  merely ends (expiry, the API saying there is no session) forgets the
  remembered account and answers, not the saved cards: they stay
  unreachable until someone logs in, and another account that logs in
  removes them. A recheck that is on its way keeps the account as it was,
  so coming back to the app offline does not log out.
- **Cleared when access goes.** Whenever the languages load, saved sets of
  another account or of a language the account may no longer learn are
  removed with their clips.
- **Saving reads the API only** (`FROM_NETWORK_ONLY`), never what is saved.
  The cards are written only once every clip is in the cache, so a saved
  set always plays. Clips already cached are not fetched again (their names
  change with their content). After saving the app asks for persistent
  storage (`navigator.storage.persist()`).
- **Header offline**: a `dataGroups` entry (freshness, 5 s timeout) for
  `/components/header/**`, whose files have no hash in their names.
- Online-only actions (labels, the language switch, wishes, record, Learn
  SRS) fail offline as they do without a connection today; a notice at the
  top says "You are offline" and since when the cards are saved.

## Consequences

- Since [ADR-0019](0019-learners-choose-their-own-languages.md) the button
  lives on the settings page (`/learn/settings`), one per language learned,
  no longer on the cards page; the offline notice points there.
- Good: the cards, listening and the word list work on a plane, with
  sound, once saved.
- Good: the device's copy is tied to an account and cleared on logout and
  when access goes.
- Bad: a deactivated account still sees its saved cards on the device until
  it is online again, at most 30 days for the session it remembers. Accepted:
  the copy is the account's own cards.
- Bad: Safari deletes what a site stored by script (localStorage,
  IndexedDB, Cache Storage) after 7 days of Safari use without a visit to
  it (ITP); apps added to the home screen are exempt. On the iPhone the app
  should be installed; saving right before the trip works in any case. The
  panel then shows nothing saved.
- Bad: the notice trusts `navigator.onLine`, which stays true on Wi-Fi
  without internet; reads and clips still come from the device then, only
  the notice is missing.
- Bad: offline the first clip may need a tap on Safari, as the cache lookup
  comes between the tap and `play()`. To be checked on the phone.
- Follow-up: slice 2 adds ratings queued in the same database and synced,
  with FSRS in the browser.

## Links

- ADR 0002 (own PWA), ADR 0004 (clips private), ADR 0006 (events only),
  ADR 0012 (authorization), ADR 0016 (listening)
- `libs/learn/state/src/lib/offline/`, `libs/shared/src/state/device-memory.ts`
