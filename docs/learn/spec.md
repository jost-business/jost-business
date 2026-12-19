# Learn app: decisions and draft specification

A personal app to learn Moroccan Arabic (Darija) and later French, with cards
built from exactly the words and sentences the user wants, and real
pronunciation. Status: **slice 1 built**, cards saved for offline use (ADR 0018); ratings offline are slice 2. The
decisions below were made with the user in conversation (2026-12-12/13); the
lasting ones are recorded in ADRs 0002–0005 (`docs/adr/`).

## Where we are

1. Done: the dev container (`.devcontainer/`, commit `9575f9a`).
2. Done: ADRs 0002–0005 accepted by the user (2026-12-13).
3. Slice 1 is built in five steps (plan agreed 2026-12-13): API → models and
   store → app scaffold, Docker, nginx → capture → review.
   - Done: step 1, the API (`008_learn.sql`, `apps/api/src/app/learn/`,
     `routes/learn.ts`, tests in Node against a throwaway database, CI with
     Postgres and ffmpeg).
   - Done: step 2, `libs/learn/state` (`@jost/learn/state`): event groups
     `[Review Page]`, `[Capture Page]`, `[Learn API]`; `ReviewStore` (session
     queue, a card due again within 20 min comes back at the end, ratings
     saved in order) and `LearnLibraryStore` (sources and cards, upload with
     progress).
   - Done: step 3, `apps/learn` at `/learn/` (PWA with an app-shell-only
     service worker, `withXhr()`, every page behind `authGuard`, navigation
     Learn / Capture, stand-in pages that load the queue and the library),
     container `learn` on 3011, nginx `location /learn/`.
   - Done: the site login moved out of travel into one page `/login` served
     by the API (ADR 0007).
   - Step 4, capture, in two parts:
     - Done: 4a, recordings: `libs/learn/capture` (page), `libs/learn/ui`
       (details form, list), `NewSourceStore` in `libs/learn/state` (tab
       recording with `getDisplayMedia` + `MediaRecorder`, chosen file,
       draft until uploaded); upload with progress, edit, delete (details
       form and edit dropped later, ADR 0015).
     - Done: 4b, marking at `capture/:sourceId`: `MarkingStore` (sound
       decoded once, range, exact preview with `AudioBufferSourceNode`,
       loop that follows the handles), waveform with two slider handles,
       card form "Save & next", the recording's cards to play, change
       (re-cut only when the range moved) and delete.
     - Done: a recording can be marked done (ADR 0008): its sound is
       deleted to save space, its cards stay (title, reel link and creator
       were dropped later, ADR 0015)
       (migration `009`, `POST /learn/sources/:id/done`, 410 for its sound).
   - Done: step 5, `libs/learn/review` at `/learn/` (since 2026-12-16 at `/learn/srs`, see below): the card with its clip
     (plays once when it comes up, again with ▶ or Space), "Show answer" (key 5),
     Again / Hard / Good / Easy with when the card comes back (keys 1–4),
     a summary when done; `card-face` and `rating-buttons` in `learn/ui`.
     `apps/learn-e2e` runs review and capture against an in-memory fake API.
   - The app shows the site header (`<jost-header>`), with Learn → Review /
     Capture as a menu like Travel (now Cards / Learn SRS / Capture / Words).
   - Done: a "new version" notice for the service worker (`SwUpdate`).
   - Done: labels on recordings (ADR 0009, decided 2026-12-15): migration
     `010`, ten seeded labels with a colour palette, label routes and
     `PUT /learn/sources/:id/labels`; the capture page manages labels, gives
     them to recordings and filters the list; the review page filters by
     labels (`?labels=2,5`, OR). No daily limit of new cards any more;
     "Practice more" goes through up to 20 cards of the labels, due or not,
     without changing the schedule.
   - Done: browsing without rating at `/learn/browse` (2026-12-15): every
     card of the labels, shuffled (`GET /learn/browse`); guess, show the
     answer, move on or back (keys ← →, a swipe on the phone); nothing is
     sent or scheduled. The answer is always hidden first and there is no
     hands-free mode: the user's choice.
   - Done: the label filter folds into one line, so many labels leave room
     on a phone (2026-12-15).
   - Done: the word list at `/learn/words` (2026-12-15), in the header menu:
     every card in the order of its word (`GET /learn/words`, with its
     recording and labels), to see before capturing whether a word is there
     already. Search (word, meaning, notes, recording; case and accents
     ignored) and the label filter run in the browser. The user decided
     against an automatic duplicate check: looking at the list is enough.
   - Done: learning with and without rating apart (2026-12-16): the start
     page `/learn/` (and the installed app's start) is the shuffled cards
     of the chosen labels, without rating; rating with FSRS moved to
     `/learn/srs`, reached only through its own menu item "Learn SRS". The
     two pages no longer link to each other (the user's choice);
     `/learn/browse` redirects to the start page.
   - Done: swiping you can see (2026-12-16): on the cards page the card
     follows the finger and tilts, flies out past 80 px (or a fast flick)
     and springs back otherwise; up to two cards lie stacked behind it.
     Until the first swipe on a device the card nudges once and a line says
     it can be swiped (`localStorage`, through the store). Less motion
     asked for: no nudge, no flying. `jost-swipe-card` in `learn/ui`.
   - Done: labels on cards instead of recordings (ADR 0010, decided
     2026-12-16), as one reel often mixes topics. Migration `011` drops the
     recordings' labels without copying them (the user sets them again). Labels are set when capturing
     a card (the form starts with those of the card made last), per word on
     `/learn/words`, and for all cards of a recording with its Labels button
     (`PATCH /learn/sources/:id/card-labels`, a label only some cards have
     shows half ticked and stays as it is unless changed).
   - Done, then superseded: visitors went through the cards of one shared
     account (ADR 0011, migration `012`); ADR 0013 took it back.
   - Done: a scene of the language behind every page (2026-12-17): the
     Darija picture (`apps/learn/src/backgrounds/darija.webp`, original in
     `libs/shared-assets/src/originals`, which no app copies) on a fixed layer, the content on frosted paper;
     text on the page itself uses the full text colour. A second language
     brings its own picture.
   - Done: roles, permissions and language sets (ADR 0012, decided
     2026-12-17, built in five steps). Step 1 is built: every API route
     declares the permission it needs. Step 2 is built (ADR 0013, migration
     `014`): cards and recordings belong to a language set (only Darija
     yet), each account's FSRS state is its own (`learn_progress`), and
     `learn_set_members` says who learns which set. Learners see Cards,
     Learn SRS, practice and Words of their sets, without Capture or the
     Labels buttons; the admin edits every set and learns only the sets they
     are a member of. Every page needs a login again: visitors see Learn in
     the header and are sent to `/login`. Step 3 is built (migration
     `015`): German is in the catalog; a switch at the top of every page
     (only with more than one set) chooses the language Cards, Learn SRS,
     Words and Capture show (the API names the set in the path,
     `/learn/sets/:language/...`; the account remembers where to start); label filters offer the
     labels that language uses; the scene follows the language (German:
     a snowy Alpine hut since 2026-12-19, `apps/learn/src/backgrounds/german.webp`). Step 4 is built (migration
     `016`): accounts can be deactivated (logged out at once, login
     refused, the last active admin protected) and the last login is noted.
     Step 5 is built: the admin app at `/admin/` (port 3012, dev 4312)
     creates accounts, sets their admin role, sets and password,
     deactivates and reactivates them, and shows each learner's progress
     per set (counts, reviews in 7 days, hard words, streak, time spent from
     the review log). An admin's changes reach the account's open tabs at
     once (`GET /access/v1/events`); `delete-user` deletes an account for
     good from the command line.
   - Done: word wishes recorded on the phone (ADR 0014, decided
     2026-12-18; migration `017`). Mina speaks Darija for Jost, Jost
     German for her. At `/learn/wishes` a learner types the English meaning
     of a word they want (with existing labels); a meaning the set has
     already is refused, naming the card. A **speaker** of the set (a new
     relation, assigned on the admin page) sees "Words to record", types
     the word in the set's language, records it with the microphone,
     listens, records again if needed and saves: the server trims the
     silence and the wish becomes a card with that clip, without a
     recording behind it. Lists update at once over the event stream. The
     one who wished, and admins, may withdraw a wish. Since 2026-12-19 a
     learner sees only the wishes they asked for ("Your wishes"); speakers
     and admins see all of the set's ("Waiting for a speaker"). Recording
     has its own page, `/learn/record`: the wishes of the chosen language
     when the account may record it, else of every set it speaks.
   - Done: recording a source with the microphone (2026-12-18): Capture's
     third way next to a tab and a file, for words said one after another
     with pauses and marked like a reel's (up to 10 minutes). Tab, this and
     the wish's word share one recorder (`audio-recorder.ts`); a capture
     recording reports as `[Source Recorder]`, a wish's word as
     `[Microphone]`, so neither store reacts to the other's.
   - Done: words written ahead (2026-12-18, migration `018`): a speaker
     or editor of a set may write the word, how it is used and an example
     with the wish, at a computer; on the phone the recorder shows them
     filled in, so the word only has to be said.
   - Done: recordings without details (ADR 0015, 2026-12-18, migration
     `019`): no title, reel link or creator any more; a recording is
     uploaded in one tap and named by when it was made.
   - Done: listening (ADR 0016, 2026-12-19): the Cards page has two ways,
     Flip and Listen (`?mode=listen`). Listen plays a card with its word
     hidden and offers four meanings (keys 1–4), the wrong ones from cards
     sharing a label first, then from the whole language. A wrong answer
     shows the right one and comes again at the end of the round. A swipe
     to the left (or →) moves on, like Next; unanswered, the question is
     skipped and not counted. To the right (or ←, Previous) goes back to
     look at the questions passed, as answered, without a new answer.
     Outside the schedule: nothing sent or kept.
   - Done: Learn SRS per learner and set (ADR 0017, 2026-12-19, migration
     `020`): the admin turns it on per set an account learns, on the admin
     page; off for everyone at first. Without it the menu has no Learn
     SRS, the page sends to the cards, and the API refuses the queue,
     practice and rating (403). Progress is kept meanwhile.
   - Done: offline cards, version 1 (ADR 0018, 2026-12-19): "Save for
     offline" on the cards page keeps the chosen language's cards, words,
     labels and clips on the device (IndexedDB, Cache Storage). Without a
     connection Cards, Listen and Words read them through an interceptor,
     clips play from the device, and the device remembers the account and
     its access for 30 days. Logout forgets all of it. No ratings offline.
     On the iPhone install the app (home screen): Safari deletes site data
     of a site not visited for 7 days otherwise.
   - Done: settings (ADR 0019, 2026-12-19): `/learn/settings`, linked as
     "Settings" in the site header for every logged-in account. Each
     account picks the languages it learns there (at least one; the admin
     still sees and changes them, and alone grants Learn SRS), and saves
     each of them for offline use; the cards page no longer offers it.
   - Next: slice 2, ratings offline (FSRS in the browser, queued and synced).

Notes from building step 1:

- ts-fsrs 6 replaced `fsrs()`/`next()` by an async `DefaultScheduler` with
  FSRS-7 by default; card fields are camelCase (`dueAt`, `stabilityFast`,
  `learningStep`, fractional `scheduledDays`). `learn_cards` stores exactly
  these.
- Clips are served at `/learn/clips/<name>` (the name changes with every
  re-cut), sources at `/learn/sources/<id>/audio`; both answer Range requests,
  which Safari needs for audio.
- The API side of deployment moved from step 3 into step 1, so the routes
  work when deployed: ffmpeg in the API image, volume `learn_data`, nginx
  location for uploads with a 180 s timeout (now
  `~ ^/api/learn/sets/[a-z]+/sources$`), backup note in
  `DEPLOYMENT.md`. Step 3 still adds the `learn` app container and
  `/learn/`.
- Angular 22's `HttpClient` uses fetch by default, which cannot report
  upload progress: the learn app needs `provideHttpClient(withXhr())`.
- Learn routes check the login `onRequest`, before the body is read, so an
  upload without a login is never streamed in.

Notes from building step 3:

- Dev: `npx nx serve api` and `npx nx serve learn` (port 4311), then open
  `localhost:4311`. The login page `/login` belongs to no app: the API serves
  it (ADR 0007), the dev server proxies it like `/api`.
- `authGuard` keeps the navigation open while it leaves for the login page;
  returning `false` let a catch-all route run it again and lose the page to
  come back to.
- A build-time `define` constant, not `isDevMode()` or `environment.ts`, is
  what lets esbuild drop a dead branch (and a lazy chunk) from the
  production bundle, and only when used directly in the condition. Tried
  and measured, then not needed once the login left the apps.
- nginx `location /learn/` has no `add_header`: one in a location drops the
  server's security headers, and the worker's scope is `/learn/` anyway.

Notes from building step 4:

- Dev: the dev container's database starts empty; create a login with
  `npx jiti apps/api/src/cli/create-user.ts <email> "<name>"`.
- Dev servers bind to `127.0.0.1`: Node resolves `localhost` to `::1`
  first, and VS Code forwards ports over IPv4, so the browser got an empty
  answer.
- The back of a card is English, not German (decided while trying 4b):
  the word pairs are Darija / English. Only labels and comments changed;
  the column is `back`.
- The card events are dispatched by the marking page, so they moved from
  `[Capture Page]` to `[Marking Page]`.
- The sound is decoded with an `OfflineAudioContext` (no click needed);
  playing needs an `AudioContext`, made on the first click and suspended
  whenever nothing plays. The decoded sound (about 115 MB for ten minutes)
  is let go when the page closes.
- A range may go up to the shorter of the decoded length and the one ffprobe
  measured on the server, which checks every range against its own.
- The waveform keeps the range it shows itself (`linkedSignal` over its
  input): held-down arrow keys repeat faster than the store's answer comes
  back in.
- With `responseType: 'arraybuffer'` an error body comes as bytes too;
  `apiErrorMessage` reads the message from them.
- Vitest for libraries crawls the spec files for packages at start
  (`optimizeDeps.entries`); otherwise Vite reloads mid-run when a test first
  imports a new package and the whole file fails, every time in CI.

## Why and how the user learns

- Sources are short Instagram reels in which someone explains ~5 Darija words
  and when to use them. Example: **smahli** = "excuse me".
- The user prepares cards **at the computer** and learns on computer and
  phone.
- First goal: a card shows the word (`smahli`) and plays **how a native
  speaker says it**, taken from the reel.

## Decisions

| Topic          | Decision                                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where          | Own Angular app at `jost.business/learn` (own container, manifest, service worker), not part of travel                                                                                                                                 |
| Form           | Installable PWA                                                                                                                                                                                                                        |
| Offline        | Cards, Listen and Words offline once saved (ADR 0018); queued reviews are slice 2                                                                                                                                                      |
| Script         | Darija in **Arabizi only** (Latin letters with digits: `3afak`, `bzzaf`, `smahli`); no Arabic script field                                                                                                                             |
| Users          | Behind the existing login (session cookie). Learners of a language set learn its cards with their own progress; admins capture and edit (ADR 0013)                                                                                     |
| Capture        | At the computer: record the reel's **tab audio** in the app (Chrome/Edge, `getDisplayMedia`) or upload an MP4 (Snipping Tool)                                                                                                          |
| Marking        | Waveform of the whole recording; set start/end per word, loop the range, fill in the card, "save & next"                                                                                                                               |
| Audio per card | **Exactly one AAC/M4A clip per card**, whatever the source; the server converts and cuts with ffmpeg; the source audio is kept so a range can be re-cut, until the recording is marked done (ADR 0008)                                 |
| Privacy        | Reel audio belongs to its creators: clips are served by the API, not by nginx like the photos, only behind the login, to the learners and editors of the card's set (ADR 0013); a recording stores nothing about its origin (ADR 0015) |
| Scheduling     | Spaced repetition with **FSRS** (`ts-fsrs`) on the server; ratings Again/Hard/Good/Easy; review log kept                                                                                                                               |
| Topics         | Labels on cards, set per word or for all cards of a recording (ADR 0010); filter with OR; practice rounds outside the FSRS schedule (ADR 0009)                                                                                         |
| Gamification   | Light: later a daily goal and streak, short sessions                                                                                                                                                                                   |

## Slice 1 (draft)

**Data** (`apps/api/src/migrations/008_learn.sql`):

- `learn_sources`: id, user, title, reel url, creator, audio file, duration
  (title, reel url and creator dropped in `019`, ADR 0015).
- `learn_cards`: id, user, language (`darija`), front (Arabizi), back
  (English), usage, example, source + start/end ms, clip file, FSRS state
  (due, stability, difficulty, reps, lapses, state, last review).
- `learn_reviews`: card, rating 1–4, time, state before/after.

**API** (`/learn/...`, all behind `requireUser`, JSON schemas): upload a
source (multipart, up to 100 MB; ffmpeg → `sources/<id>.m4a`), list/patch/
delete sources, create/update/delete cards (cutting the clip), list cards,
review queue (due cards + all new cards, optionally of some labels; ADR 0009), rate a card (ts-fsrs, one
transaction), stream audio after an ownership check
(`Cache-Control: private, immutable`, new file name on every re-cut). Files
under `LEARN_DIR=/data/learn` on a new volume `learn_data`; ffmpeg via
`apk add` in the API image, spawned with an argument array (no shell). Limits:
source ≤ 10 min, clip 0.2–15 s.

**Frontend**: `apps/learn` (port 3011, base href `/learn/`, nginx location,
compose service on 127.0.0.1); libs under `libs/learn/` with a new
`scope:learn`: `state` (LearnStore), `review` (session: card with ▶, show
answer, rate; keys Space to play again, 5 for the answer, 1–4 to rate), `capture` (sources, record tab or upload,
marking view, card list), `ui` (waveform with draggable and keyboard-movable
handles, play button, card face, rating buttons). Range preview with
`AudioBufferSourceNode.start(0, offset, duration)` for exact playback.

**Order of work**: ADRs → migration, audio module, routes, FSRS (tried
against a throwaway Postgres) → models and store → app scaffold, Docker,
nginx → capture → review → e2e project `apps/learn-e2e` → `reviewer` agent →
commit on request.

## ADRs to write

- 0002 Learning app as its own PWA at `/learn`
- 0003 Schedule reviews with FSRS on the server
- 0004 One private AAC clip per card, cut by the server with ffmpeg
- 0005 Darija in Arabizi only

## Later (ideas, not decided)

- **Offline ratings** (slice 2): cards and clips are saved already (ADR
  0018); compute FSRS in the browser (ts-fsrs runs there too), queue ratings
  in the same IndexedDB and sync.
- **Self-comparison** (microphone recording of a speaker is built, ADR
  0014): record yourself and listen next to the original. Automatic checking of spoken Darija does not work reliably
  (speech recognition knows Modern Standard Arabic, not Darija); a rough
  similarity score for single words is possible.
- **French**: the browser's speech synthesis reads it, no recording needed.
  Cards could show English, Darija and French at once (Darija borrows many
  French words: tomobil, tabla, frigo).
- **Variants** on a card: smeḥ li (to a man), smḥi li (to a woman), smḥu li
  (to several).
- **Screenshot to cards** and **audio to cards** with AI (e.g. an audio model
  via OpenRouter or a provider directly): the user confirms suggestions.
  Darija quality of such models is weak; API key on the server only; audio
  goes to a third party. Needs its own ADR.
- **Exercise types**: listening with four meanings is built (ADR 0016);
  still open: build the sentence from tiles, type the answer (tolerant of
  small mistakes), and a schedule of its own per exercise type (ADR 0016,
  option B).
- **Speech recognition models trained on Darija**: open models exist, uneven
  quality, need server resources; a project of its own.
