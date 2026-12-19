# Architecture Decision Records

Why the repo is built the way it is. How to write one: `.claude/skills/adr/`.

| ADR                                                                    | Decision                                                            | Status                                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [0001](0001-record-architecture-decisions.md)                          | Record architecture decisions                                       | Accepted                                                                               |
| [0002](0002-learning-app-as-own-pwa-at-learn.md)                       | Learning app as its own PWA at `/learn`                             | Accepted                                                                               |
| [0003](0003-schedule-reviews-with-fsrs-on-the-server.md)               | Schedule reviews with FSRS on the server                            | Accepted; state per account since [0013](0013-language-sets-with-per-user-progress.md) |
| [0004](0004-one-private-aac-clip-per-card.md)                          | One private AAC clip per card, cut by the server with ffmpeg        | Accepted                                                                               |
| [0005](0005-darija-in-arabizi-only.md)                                 | Darija in Arabizi only                                              | Accepted                                                                               |
| [0006](0006-learn-app-state-through-signalstore-events.md)             | Learn app state through SignalStore events                          | Accepted                                                                               |
| [0007](0007-one-login-page-served-by-the-api.md)                       | One login page for the whole site, served by the API                | Accepted                                                                               |
| [0008](0008-let-go-of-a-recordings-sound-once-it-is-done.md)           | Let go of a recording's sound once it is done                       | Accepted                                                                               |
| [0009](0009-labels-on-recordings-and-practice-outside-the-schedule.md) | Labels on recordings, no daily limit, practice outside the schedule | Accepted; labels superseded by [0010](0010-labels-on-cards.md)                         |
| [0010](0010-labels-on-cards.md)                                        | Labels on cards                                                     | Accepted                                                                               |
| [0011](0011-visitors-browse-the-shared-cards.md)                       | Visitors browse the cards of one shared account                     | Superseded by [0013](0013-language-sets-with-per-user-progress.md)                     |
| [0012](0012-authorization-as-relations-with-an-authzen-pdp.md)         | Authorization as relations, decided by an AuthZEN-shaped PDP        | Accepted                                                                               |
| [0013](0013-language-sets-with-per-user-progress.md)                   | Language sets with per-user progress                                | Accepted                                                                               |
| [0014](0014-word-wishes-recorded-by-a-speaker-of-the-set.md)           | Word wishes, recorded on the phone by a speaker of the set          | Accepted                                                                               |
| [0015](0015-recordings-are-only-material-for-cards.md)                 | Recordings are only material for cards                              | Accepted                                                                               |
| [0016](0016-listening-is-practice-outside-the-schedule.md)             | Listening is practice outside the schedule                          | Accepted                                                                               |
