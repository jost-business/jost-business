# 0009. Labels on recordings, no daily limit, practice outside the schedule

- **Status:** Accepted; labels on recordings superseded by [ADR-0010](0010-labels-on-cards.md)
- **Date:** 2026-12-15
- **Deciders:** Jost
- **Scope:** `apps/api` (migration `010_learn_labels.sql`, `routes/learn.ts`),
  `libs/models`, `libs/learn/*`

## Context

The user wants to learn by topic, like Gmail labels: give each recording
labels such as "Shopping & souk" or "Home & household", then learn only the
cards of some labels. Until now the review queue held every due card plus at
most 10 new cards a day (ADR 0003), and the user had to wait for cards to be
due. The user wants to learn words of a topic whenever and as often as they
like.

The app has one user. `learn_sources` and `learn_cards` carry a `user_id`
from slice 1; labels do not need one.

## Decision drivers

- Learn a topic on demand, as often as wanted.
- Practising on demand must not spoil the FSRS schedule: a card reviewed ten
  times in a day would look well known and drift months ahead.
- One place to label: a reel is about one situation, so its words share it.
- Filtering stays a plain, indexed SQL query; labels can be renamed without
  touching the cards.
- Short, readable addresses for a filter (`/learn/?labels=2,5`).

## Options

### Option A: labels on recordings, in their own tables (chosen)

`learn_labels (id, name, color)` and `learn_source_labels (source_id,
label_id)`. Cards get the labels of their recording.

- Good, because one action labels all words of a reel.
- Good, because renaming or recolouring a label is one row; deleting it
  removes only the links (`ON DELETE CASCADE`), the recordings stay.
- Good, because "any of these labels" is one `IN (SELECT …)` over an index.
- Bad, because a single card cannot have a label its recording has not.

### Option B: labels on cards

- Good, because each word could be filed on its own.
- Bad, because every card of a reel has to be labelled one by one.

### Option C: a text array of label names on the recording

- Good, because no extra table.
- Bad, because renaming a label means updating every row; no colour or
  order per label; typos make new labels.

For the schedule:

### Option 1: keep the daily limit of 10 new cards

- Bad, because it is exactly what the user does not want.

### Option 2: no limit, and practice rounds that leave the schedule alone (chosen)

The review queue brings all due cards and all new cards of the chosen labels.
"Practice more" loads up to 20 cards of the labels at random, due or not;
their ratings stay in the browser.

- Good, because the user learns as much as they like, and FSRS still sees
  only real reviews.
- Bad, because practice ratings leave no trace in `learn_reviews`.

### Option 3: rate practice cards into FSRS too

- Bad, because reviews long before the due date make FSRS overestimate how
  well a word is known.

## Decision

Chosen: **Option A** and **Option 2**. Labels sit on recordings in
normalized tables with integer ids, so filters are short and renames cheap.
The daily limit goes; practice rounds give "as often as I want" without
distorting the schedule.

Details:

- Labels have no `user_id`: the app has one user. The login stays.
- Names are unique ignoring case and outer spaces, 1–40 characters.
- Colours come from a fixed palette of ten names (`LEARN_LABEL_COLORS`):
  mint, coral, sand, sky, petrol, olive, rose, plum, slate, amber. The
  browser maps them to background and text colours with at least 4.5:1
  contrast.
- Ten labels are seeded: Greetings & manners, Shopping & souk, Food & drink,
  Getting around, Numbers, time & money, Home & household, People & family,
  Reactions & feelings, Questions, Slang & humour.
- `PUT /learn/sources/:id/labels` sets all labels of a recording at once.
- Several labels in a filter combine with OR.

## Consequences

- Good: learning by topic on the review page (`?labels=…`, kept on reload),
  and the capture page's list filtered the same way.
- Good: ADR 0003's "up to 10 new cards a day" is replaced by "all new cards";
  the queue query stays plain.
- Bad: a large batch of new recordings brings many new cards at once; the
  user decides how far to go in a session.
- Bad: practice ratings are not stored; if they should count for streaks or
  statistics later, they need their own table, apart from `learn_reviews`.
- Added later (2026-12-15): browsing at `/learn/browse` follows the same
  rule: every card of the labels, shuffled, without rating, nothing stored.
  Since 2026-12-16 it is the start page `/learn/`; rating is at `/learn/srs`.
- Follow-up: labels on single cards, if a reel mixes topics often. Done in
  [ADR-0010](0010-labels-on-cards.md) (2026-12-16).
- Follow-up: slice 2 (offline) has to cache labels and practise offline too.

## Links

- [ADR-0003](0003-schedule-reviews-with-fsrs-on-the-server.md): the daily
  limit of new cards it mentions is dropped here.
- [ADR-0006](0006-learn-app-state-through-signalstore-events.md): the label
  and practice events follow it.
- `docs/learn/spec.md`
