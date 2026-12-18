# 0004. One private AAC clip per card, cut by the server with ffmpeg

- **Status:** Accepted; clips are served to the learners and editors of the card's set since [ADR-0013](0013-language-sets-with-per-user-progress.md) (the public clips of ADR-0011 are gone)
- **Date:** 2026-12-13
- **Deciders:** Jost
- **Scope:** `apps/api` (learn module, Dockerfile), docker-compose (volume
  `learn_data`), nginx, `libs/learn/*`

## Context

Each card plays how a native speaker says the word, taken from an Instagram
reel. The user captures the reel at the computer, either as tab audio
recorded in the app (`getDisplayMedia`, Chrome/Edge, WebM/Opus) or as an
uploaded MP4, and marks start and end per word on a waveform. One source
holds about five words. The audio belongs to the reel's creators: fine for
personal learning, not for publishing. Photos today are served by nginx
directly from the `photos_data` volume, without a login check.

## Decision drivers

- Plays on every target device, including Safari on iPhone.
- Simple and reliable playback on the card, also offline later (one small
  file to cache).
- Audio from others is reachable only by its owner, behind the login.
- A range can be fixed later without capturing again.
- No shell injection or untrusted file handling on the server.

## Options

### Option A: Keep the source, play a range of it on the card

- Good, because no cutting and no extra files.
- Bad, because every card loads the whole source (up to 10 min) and seeks;
  seeking in WebM/MP4 is imprecise in some browsers, and offline caching
  stores whole sources.

### Option B: Cut in the browser, upload the clip

- Good, because the server needs no ffmpeg.
- Bad, because encoding AAC in the browser is not available everywhere
  (`MediaRecorder` formats differ by browser); the result would depend on
  the capture device.

### Option C: Server cuts one AAC/M4A clip per card with ffmpeg

The upload is converted once to `sources/<id>.m4a` (AAC). Creating or
changing a card cuts `clips/<card>-<version>.m4a` from it. ffmpeg comes from
`apk add` in the API image and is spawned with an argument array, never a
shell. Files live under `LEARN_DIR=/data/learn` on a new volume
`learn_data`, which nginx does **not** mount. The API streams a clip only
after checking that the card belongs to the logged-in user, with
`Cache-Control: private, immutable`; a re-cut gets a new file name.

- Good, because AAC/M4A plays everywhere, including iOS Safari.
- Good, because a card loads a few KB, and offline caching (slice 2) stores
  exactly the clips needed.
- Good, because the source stays, so a range can be re-cut.
- Good, because clips are private by construction: no public path exists.
- Bad, because ffmpeg adds roughly 50–100 MB to the API image and CPU work on
  upload.
- Bad, because the API, not nginx, serves these files (small, so acceptable).

## Decision

Chosen: **Option C**, because it is the only option that plays reliably on
the iPhone, keeps each card a small cacheable file, and makes the creators'
audio private by construction.

## Consequences

- Good: one predictable format for playback and caching.
- Good: the source link and creator are stored with every source. (No
  longer since [ADR-0015](0015-recordings-are-only-material-for-cards.md):
  they were never filled in and were dropped.)
- Bad: bigger API image and an extra volume to back up.
- Limits: upload ≤ 100 MB, source ≤ 10 min, clip 0.2–15 s; checked before
  ffmpeg runs.
- Follow-up: `apk add ffmpeg` in `apps/api/Dockerfile`, volume `learn_data`
  in compose, `LEARN_DIR` in `.env.example`, backup note in `DEPLOYMENT.md`.
- Follow-up: deleting a card or source deletes its files.

## Links

- Amended by [ADR-0008](0008-let-go-of-a-recordings-sound-once-it-is-done.md):
  a recording marked done loses its sound, so its ranges stay as they are.
- `docs/learn/spec.md`
- [ADR-0002](0002-learning-app-as-own-pwa-at-learn.md)
