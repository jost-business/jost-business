# 0014. Word wishes recorded by a speaker of the set

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Jost
- **Scope:** `apps/api` (authorization model, learn routes, migration 017),
  `libs/models`, `libs/learn/*`, `apps/learn`, admin app, site header

## Context

Cards come from recordings of reels, cut on the waveform at a computer
(ADR 0004). For Darija there is little else; for German there is plenty, but
the two learners here are each other's native speakers: Mina speaks Darija,
Jost German. They want to help each other on the phone: the one learning
asks for a word, the other says it into the microphone.

Recording a whole card is an editor's job today (`can_capture`, admins
only). Mina must not become an admin to say Darija words, and Jost does not
learn German, so neither is the learner of the set they speak.

## Decision drivers

- One tap for the one asking, a few for the one speaking, on a phone.
- The speaker gets exactly what speaking needs, in that set only.
- Cards keep their rule: exactly one clip each (ADR 0004); learning pages
  do not change.
- The new role is one more relation in the model (ADR 0012), with its rows
  in the permission matrix.

## Options

### Option A: make the speaker an admin

- Good, because nothing new is needed.
- Bad, because she could then manage accounts, trips and every set.

### Option B: long recordings on the phone, cut as today

- Good, because little new code: only the microphone as another source.
- Bad, because cutting on a waveform is fiddly on a phone, and the learner
  has no say in which words come.

### Option C: a wish list, fulfilled one word at a time by a speaker of the set

The learner types the English meaning of a word they want. A speaker of the
set sees the open wishes, types the word in their language (German, or
Darija in Arabizi), records it on the phone, listens, records again if
needed, and saves: the wish becomes a normal card.

- Good, because each side does what only they can: the learner knows what
  they need, the speaker knows the word and how it sounds.
- Good, because the speaker role is small and per set.
- Bad, because it is a new table, new routes, a recorder for the
  microphone and a page built for phones.

## Decision

Chosen: **Option C**.

- **Roles:** a set gets the relation `speaker` (`learn_set_speakers`,
  assigned on the admin page next to the sets an account learns). A speaker
  records wishes of that set and nothing else; they need not learn it.
  ```
  type set
    relations
      define speaker: [user]          # learn_set_speakers
      define can_wish: learner or editor
      define can_record: speaker or editor
  type wish
    relations
      define parent: [set]            # learn_word_wishes.language
      define wisher: [user]           # learn_word_wishes.wished_by
      define can_view: wisher or speaker from parent or editor from parent
      define can_withdraw: wisher or editor from parent
      define can_record: can_record from parent
  ```
- **Wishes** live in their own table (`learn_word_wishes`: set, English
  meaning, who wished, labels from the existing ones). A wish for a meaning
  the set already has a card or an open wish for is refused, naming it.
  The one who wished, and admins, may withdraw it. Speakers and admins see
  all its open wishes, a learner only their own (until 2026-12-19 every
  learner of the set saw them all, `learner from parent`: a word written
  ahead by an admin showed a learner the card to come, with its answer). A
  learner asking for a meaning someone else wished for already is told so
  and that it becomes a card once recorded: they learn that the meaning is
  coming, not the word.
- **Recording:** `MediaRecorder` on the microphone (`getUserMedia`, HTTPS),
  the same recorder as for tab audio with another source. The API trims the
  silence before and after the word with ffmpeg, keeps the result as the
  card's clip (AAC, 0.2–15 s) and no source recording: the card's
  `source_id` is empty, as for a card whose recording was deleted.
- **Fulfilling:** in one transaction the wish is locked, the card is made
  with the speaker's word (front), the wish's meaning (back), optional usage
  and example, and the wish's labels, and the wish is deleted. Two speakers
  recording the same wish at once: the second gets 409.
- **Telling the others:** `wishes-changed` goes over the existing event
  stream (ADR 0012) to everyone who may see the wish, so the list
  and the count of words to record update at once. No push notifications.
- **Later:** recording yourself to compare with the speaker's clip.

## Consequences

- Good: Mina and Jost each fill the other's set, with nothing more than the
  right to record it.
- Good: the speaker role shows the model's point: a new way to take part is
  one relation and its source, decided by the same PDP and matrix.
- Bad: a recorded card has no recording behind it, so its range cannot be
  cut again; to fix the sound, the wish is made again.
- Bad: the trimming guesses where silence is (below -45 dB, keeping
  50 ms each side; 150 ms until
  2026-12-19, which left a noticeable pause); a noisy room may leave some of it. The speaker hears
  their take before saving, not the trimmed clip, and an account that only
  speaks a set cannot play its cards.
- Bad: an account that only speaks a set sees the wish page but no cards of
  it.
- The event stream of ADR 0012 now carries more than access: one stream per
  tab (`ACCOUNT_EVENTS`), which the access store and the wish page share.
- Added 2026-12-18: a wish may carry the word, how it is used and an
  example, written ahead at a computer (migration `018`); the speaker finds
  them filled in and only has to say the word. The form offers them to
  speakers and editors of the set, who know its words. The API takes them
  from anyone who may wish, without a permission of their own: nothing
  reaches a card before the speaker has read and possibly corrected it.
- Added 2026-12-19: wishing and recording are two pages. `/learn/wishes`
  (for those who may wish) asks for words of the chosen language and lists
  a learner's own wishes as "Your wishes", shown once there are some, or
  every open wish of the set as "Waiting for a speaker" for its speakers
  and editors. `/learn/record` (for those who may record) lists the wishes
  to record: of the chosen language when the account may record it, so an
  editor's language switch applies, else of every set it speaks, so a
  learner of German who speaks Darija still finds the Darija wishes. Each
  page opens only for an account allowed it in some set; the menu lists
  them the same way. One page for both had mixed the two roles, and an
  editor saw every set's words to record whatever language was chosen.

## Links

- [ADR-0004](0004-one-private-aac-clip-per-card.md): one clip per card.
- [ADR-0012](0012-authorization-as-relations-with-an-authzen-pdp.md): the
  model, the matrix and the event stream.
- [ADR-0013](0013-language-sets-with-per-user-progress.md): sets, learners
  and the admin app.
