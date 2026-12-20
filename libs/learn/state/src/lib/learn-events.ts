import { type } from '@ngrx/signals';
import { eventGroup } from '@ngrx/signals/events';
import type {
  LearnCardPatch,
  LearnLabelDto,
  LearnLabelInput,
  LearnLanguage,
  LearnLanguagesDto,
  LearnRating,
  LearnWishDto,
  LearnWishRecordedDto,
  NewLearnCard,
} from '@jost/models';
import type { LearnBrowseCard, LearnCard, LearnQueueCard, LearnRange, LearnSource, NewLearnSource } from './learn-models';
import type { ListenQuestion } from './listen-round';
import type { OfflineSummary } from './offline/offline-storage';

// Events say what happened, from the view of where it happened, in the past
// tense (ADR 0006). Pages dispatch what the user did; the stores' handlers
// dispatch what the API answered. Who reacts is up to the stores.

/** What the user does while learning. */
export const reviewPageEvents = eventGroup({
  source: 'Review Page',
  events: {
    /** With the labels from the page's address; none for all cards. */
    opened: type<{ labelIds: number[] }>(),
    /** Only cards with any of these labels; none for all. */
    labelsFiltered: type<{ labelIds: number[] }>(),
    /** A round of cards whether due or not; ratings do not change the schedule (ADR 0009). */
    practiceStarted: type<void>(),
    /** Back from a practice round to the due cards. */
    practiceEnded: type<void>(),
    /** Loading the cards failed and the user tries again. */
    retried: type<void>(),
    closed: type<void>(),
    /** The card's clip asked for again; each new card plays once by itself. */
    clipPlayed: type<{ url: string }>(),
    answerShown: type<void>(),
    cardRated: type<{ card: LearnQueueCard; rating: LearnRating }>(),
  },
});

/** What the user does while going through cards without rating them. */
export const browsePageEvents = eventGroup({
  source: 'Browse Page',
  events: {
    /** With the labels from the page's address; none for all cards. */
    opened: type<{ labelIds: number[] }>(),
    labelsFiltered: type<{ labelIds: number[] }>(),
    /** All cards again, in a new order. */
    reshuffled: type<void>(),
    /** Loading the cards failed and the user tries again. */
    retried: type<void>(),
    closed: type<void>(),
    clipPlayed: type<{ url: string }>(),
    answerShown: type<void>(),
    /** By a swipe, or by a key or button; the first swipe ends the swipe hint. */
    movedOn: type<{ swiped: boolean }>(),
    wentBack: type<{ swiped: boolean }>(),
  },
});

/** What browsing decides by itself. */
export const browseStoreEvents = eventGroup({
  source: 'Browse Store',
  events: {
    /** The filter named labels that do not exist (any more); these are the ones left. */
    unknownLabelsDropped: type<{ labelIds: number[] }>(),
  },
});

/** What the user does while listening to cards and picking their meaning (ADR 0016). */
export const listenPageEvents = eventGroup({
  source: 'Listen Page',
  events: {
    /** With the labels from the page's address; none for all cards. */
    opened: type<{ labelIds: number[] }>(),
    labelsFiltered: type<{ labelIds: number[] }>(),
    /** A new round of the same cards, in a new order. */
    reshuffled: type<void>(),
    /** Loading the cards failed and the user tries again. */
    retried: type<void>(),
    closed: type<void>(),
    clipPlayed: type<{ url: string }>(),
    /** One of the meanings offered; only the first answer to a question counts. */
    answerChosen: type<{ meaning: string }>(),
    /** On to the next question, skipping it when unanswered; looking back, one step forward again. */
    movedOn: type<void>(),
    /** Back to look at the question before, as it was answered. */
    wentBack: type<void>(),
  },
});

/** What the listening round decides by itself. */
export const listenStoreEvents = eventGroup({
  source: 'Listen Store',
  events: {
    /** The filter named labels that do not exist (any more); these are the ones left. */
    unknownLabelsDropped: type<{ labelIds: number[] }>(),
    /** The questions of a new round, their order and their choices drawn at random. */
    roundDealt: type<{ questions: ListenQuestion[] }>(),
  },
});

/** What the review session decides by itself. */
export const reviewStoreEvents = eventGroup({
  source: 'Review Store',
  events: {
    /** The filter named labels that do not exist (any more); these are the ones left. */
    unknownLabelsDropped: type<{ labelIds: number[] }>(),
  },
});

/** What the user does while turning reels into cards. */
export const capturePageEvents = eventGroup({
  source: 'Capture Page',
  events: {
    opened: type<void>(),
    closed: type<void>(),
    tabRecordingStarted: type<void>(),
    microphoneRecordingStarted: type<void>(),
    /** Ends the running recording, of a tab or of the microphone. */
    recordingStopped: type<void>(),
    fileChosen: type<{ file: File }>(),
    draftDiscarded: type<void>(),
    recordingSubmitted: type<NewLearnSource>(),
    sourceDeleted: type<{ id: string }>(),
    /** Labels for every card of the recording, and labels to take from each (ADR 0010). */
    sourceCardLabelsChanged: type<{ id: string; add: number[]; remove: number[] }>(),
    /** The list shows recordings with any of these labels; none for all. */
    labelsFiltered: type<{ labelIds: number[] }>(),
    labelCreated: type<LearnLabelInput>(),
    labelEdited: type<{ id: number; changes: Partial<LearnLabelInput> }>(),
    labelDeleted: type<{ id: number }>(),
  },
});

/** What the user does while marking words in one recording and making cards of them. */
export const markingPageEvents = eventGroup({
  source: 'Marking Page',
  events: {
    /** With the recording and its set, both from the page's address. */
    opened: type<{ sourceId: string; language: LearnLanguage }>(),
    closed: type<void>(),
    rangeChanged: type<LearnRange>(),
    previewStarted: type<void>(),
    previewStopped: type<void>(),
    loopToggled: type<void>(),
    clipPlayed: type<{ url: string }>(),
    cardChosen: type<{ id: string; range: LearnRange }>(),
    cardEditCancelled: type<void>(),
    cardSubmitted: type<NewLearnCard>(),
    cardEdited: type<{ id: string; changes: LearnCardPatch }>(),
    cardDeleted: type<{ id: string }>(),
    /** All words marked: the recording's sound can go (ADR 0008). */
    sourceMarkedDone: type<{ id: string }>(),
  },
});

/** What loading and playing a recording's sound reports. */
export const sourceAudioEvents = eventGroup({
  source: 'Source Audio',
  events: {
    decoded: type<{ sourceId: string; audio: AudioBuffer; durationMs: number }>(),
    /** The recording is done: there is no sound to load (ADR 0008). */
    gone: type<{ sourceId: string }>(),
    loadFailed: type<{ sourceId: string; message: string }>(),
    previewEnded: type<void>(),
  },
});

/** What the user does on the list of all words. */
export const wordsPageEvents = eventGroup({
  source: 'Words Page',
  events: {
    /** With the labels from the page's address; none for all words. */
    opened: type<{ labelIds: number[] }>(),
    labelsFiltered: type<{ labelIds: number[] }>(),
    /** Whether words without any label show too. */
    unlabelledFiltered: type<{ unlabelled: boolean }>(),
    /** What the search field holds now; empty for no search. */
    searched: type<{ query: string }>(),
    /** Loading the words failed and the user tries again. */
    retried: type<void>(),
    closed: type<void>(),
    clipPlayed: type<{ url: string }>(),
    /** All the labels the word's card has from now on (ADR 0010). */
    cardLabelsChanged: type<{ id: string; labelIds: number[] }>(),
  },
});

/** What the words list decides by itself. */
export const wordsStoreEvents = eventGroup({
  source: 'Words Store',
  events: {
    /** Labels from the address that do not exist (any more) were taken out of the filter. */
    unknownLabelsDropped: type<{ labelIds: number[] }>(),
  },
});

/** What the recording of a new source reports, of a tab or of the microphone. */
export const sourceRecorderEvents = eventGroup({
  source: 'Source Recorder',
  events: {
    started: type<{ startedAt: Date }>(),
    finished: type<{ file: Blob; fileName: string }>(),
    failed: type<{ message: string }>(),
  },
});

/** What the user does on the page where words are wished for (ADR 0014). */
export const wishesPageEvents = eventGroup({
  source: 'Wishes Page',
  events: {
    opened: type<void>(),
    closed: type<void>(),
    /** Loading failed and the user tries again. */
    retried: type<void>(),
    /**
     * A learner asks for a word of the chosen set, by its English meaning; a
     * speaker or editor may write the word ahead, for the speaker to just say.
     */
    wished: type<{ meaning: string; labelIds: number[]; front: string | null; usage: string | null; example: string | null }>(),
    withdrawn: type<{ id: string }>(),
  },
});

/** What the user does on the page where a speaker records wished words (ADR 0014). */
export const recordPageEvents = eventGroup({
  source: 'Record Page',
  events: {
    opened: type<void>(),
    closed: type<void>(),
    /** Loading failed and the user tries again. */
    retried: type<void>(),
    /** A speaker starts saying the wished word into the microphone; again for a new take. */
    recordingStarted: type<{ wishId: string }>(),
    recordingStopped: type<void>(),
    /** The take is thrown away, without recording another. */
    takeDiscarded: type<void>(),
    /** The take and the word as written become the wish's card. */
    takeSaved: type<{ wishId: string; front: string; usage: string | null; example: string | null }>(),
  },
});

/** What the microphone recording reports. */
export const microphoneEvents = eventGroup({
  source: 'Microphone',
  events: {
    started: type<{ startedAt: Date }>(),
    finished: type<{ file: Blob }>(),
    failed: type<{ message: string }>(),
  },
});

/** What the API tells the open tabs by itself, over the account's event stream. */
export const accountStreamEvents = eventGroup({
  source: 'Account Stream',
  events: {
    /** A wish of a set the account learns or speaks changed, or its access did: the lists load again. */
    wishesChanged: type<void>(),
    /** The account's access changed (ADR 0012), e.g. Learn SRS turned on or off (ADR 0017). */
    accessChanged: type<void>(),
    /** The account's access changed, or the stream was away: its languages load again (ADR 0019). */
    languagesChanged: type<void>(),
  },
});

/** The page events that change something on the server. */
export type LearnLibraryChange = ReturnType<
  | typeof capturePageEvents.sourceDeleted
  | typeof capturePageEvents.sourceCardLabelsChanged
  | typeof markingPageEvents.cardSubmitted
  | typeof markingPageEvents.cardEdited
  | typeof markingPageEvents.cardDeleted
  | typeof markingPageEvents.sourceMarkedDone
>;

/** The switch at the top of every page, for accounts with more than one set (ADR 0013). */
export const languageSwitchEvents = eventGroup({
  source: 'Language Switch',
  events: {
    languageChosen: type<{ language: LearnLanguage }>(),
  },
});

/** What the learning API answered. */
export const learnApiEvents = eventGroup({
  source: 'Learn API',
  events: {
    queueLoaded: type<{ cards: LearnQueueCard[] }>(),
    practiceLoaded: type<{ cards: LearnQueueCard[] }>(),
    browseLoaded: type<{ cards: LearnBrowseCard[] }>(),
    browseLoadFailed: type<{ message: string }>(),
    /** The session ended meanwhile: the page goes to the login. */
    browseLoginRequired: type<void>(),
    /** Every card of the chosen language, for a listening round and the meanings it offers. */
    listenCardsLoaded: type<{ cards: LearnBrowseCard[] }>(),
    listenLoadFailed: type<{ message: string }>(),
    /** The session ended meanwhile: the page goes to the login. */
    listenLoginRequired: type<void>(),
    wordsLoaded: type<{ words: LearnCard[] }>(),
    wordsLoadFailed: type<{ message: string }>(),
    queueLoadFailed: type<{ message: string }>(),
    cardRated: type<{ card: LearnQueueCard; rating: LearnRating }>(),
    ratingFailed: type<{ card: LearnQueueCard; rating: LearnRating; message: string }>(),

    libraryLoaded: type<{ language: LearnLanguage; sources: LearnSource[]; cards: LearnCard[] }>(),
    libraryLoadFailed: type<{ message: string }>(),
    uploadProgressed: type<{ percent: number }>(),
    uploadFailed: type<{ message: string }>(),
    sourceCreated: type<LearnSource>(),
    sourceUpdated: type<LearnSource>(),
    sourceRemoved: type<{ id: string }>(),
    cardCreated: type<LearnCard>(),
    cardUpdated: type<LearnCard>(),
    cardRemoved: type<{ id: string }>(),
    /** The labels went on or came off every card of the recording. */
    sourceCardsLabelled: type<{ source: LearnSource; add: number[]; remove: number[] }>(),
    /** A word's labels, changed on the words page. */
    wordLabelsSaved: type<LearnCard>(),
    wordLabelsSaveFailed: type<{ id: string; message: string }>(),
    labelsLoaded: type<{ labels: LearnLabelDto[] }>(),
    labelsLoadFailed: type<{ message: string }>(),
    labelCreated: type<LearnLabelDto>(),
    labelUpdated: type<LearnLabelDto>(),
    labelRemoved: type<{ id: number }>(),
    labelChangeFailed: type<{ message: string }>(),
    languagesLoaded: type<LearnLanguagesDto>(),
    languagesLoadFailed: type<{ message: string }>(),
    /** The choice is saved: pages showing cards load those of the new language. */
    languageChanged: type<LearnLanguagesDto>(),
    languageChangeFailed: type<{ message: string }>(),
    /** A language was joined or left (ADR 0019): what the account learns and may choose now. */
    membershipChanged: type<LearnLanguagesDto>(),
    membershipChangeFailed: type<{ language: LearnLanguage; message: string }>(),
    /** The chosen set's open wishes the account may see (empty without a set). */
    wishesLoaded: type<{ wishes: LearnWishDto[] }>(),
    wishesLoadFailed: type<{ message: string }>(),
    /** The open wishes the account may record, in any set. */
    toRecordLoaded: type<{ toRecord: LearnWishDto[] }>(),
    toRecordLoadFailed: type<{ message: string }>(),
    wishAdded: type<LearnWishDto>(),
    wishFailed: type<{ message: string }>(),
    wishWithdrawn: type<{ id: string }>(),
    wishWithdrawFailed: type<{ id: string; message: string }>(),
    /** The wish is a card now, and gone. */
    wishRecorded: type<{ wishId: string; card: LearnWishRecordedDto }>(),
    wishRecordFailed: type<{ wishId: string; message: string }>(),
    /** A change was not saved; cause is the event that asked for it. */
    changeFailed: type<{ cause: LearnLibraryChange; message: string }>(),
  },
});

/** What the service worker tells the app about its versions. */
export const serviceWorkerEvents = eventGroup({
  source: 'Service Worker',
  events: {
    /** A new version is downloaded; a reload starts it. */
    versionReady: type<void>(),
    /** The version this tab runs cannot load its files anymore; only a reload helps. */
    versionBroken: type<{ reason: string }>(),
  },
});

/** What the browser tells about the page. */
export const documentEvents = eventGroup({
  source: 'Document',
  events: {
    becameVisible: type<void>(),
  },
});

/** What the user does with the notice about a new version. */
export const updateNoticeEvents = eventGroup({
  source: 'Update Notice',
  events: {
    reloadChosen: type<void>(),
    dismissed: type<void>(),
  },
});

/** A panel on the settings page that saves a language for offline use (ADR 0018). */
export const offlinePanelEvents = eventGroup({
  source: 'Offline Panel',
  events: {
    /** Save, or save again, the cards and clips of the language. */
    saveChosen: type<{ language: LearnLanguage }>(),
  },
});

/** The settings page: the languages the account learns (ADR 0019) and what is saved offline. */
export const settingsPageEvents = eventGroup({
  source: 'Settings Page',
  events: {
    opened: type<void>(),
    retried: type<void>(),
    /** Start learning it. */
    languageJoined: type<{ language: LearnLanguage }>(),
    /** Stop learning it; the API keeps at least one. */
    languageLeft: type<{ language: LearnLanguage }>(),
  },
});

/** What the device answered about the cards saved for offline use. */
export const offlineStorageEvents = eventGroup({
  source: 'Offline Storage',
  events: {
    /** The sets the logged-in account saved, after those it may no longer learn were removed. */
    setsRead: type<{ sets: OfflineSummary[] }>(),
    /** The cards are fetched; the clips follow, `done` of `total` there. */
    savingProgressed: type<{ done: number; total: number }>(),
    setSaved: type<OfflineSummary>(),
    savingFailed: type<{ language: LearnLanguage; message: string }>(),
    /** Saving stopped because the account left the language meanwhile; nothing of it is kept. */
    savingStopped: type<{ language: LearnLanguage }>(),
    /** The session ended (a logout here or in another tab): the device keeps nothing for it. */
    forgotten: type<void>(),
  },
});

/** What the browser tells about the connection. */
export const networkEvents = eventGroup({
  source: 'Network',
  events: {
    wentOffline: type<void>(),
    cameOnline: type<void>(),
  },
});
