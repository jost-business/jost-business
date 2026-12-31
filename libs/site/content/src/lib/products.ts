import type { TopicId } from './architecture';

/** A picture of a product, in apps/site/public. */
export interface Screenshot {
  src: string;
  /** What it shows, for whoever cannot see it. */
  alt: string;
  caption: string;
  width: number;
  height: number;
}

/** An architecture decision a reader can follow without knowing the code. */
export interface Decision {
  title: string;
  /** What had to be solved. */
  problem: string;
  /** What was chosen, and the price of it. */
  choice: string;
}

/** Something a visitor can open without an account. */
export interface LiveLink {
  label: string;
  href: string;
}

export interface Product {
  /** Its address: /products/<id>. */
  id: string;
  name: string;
  /** One line, on the card and in link previews. */
  tagline: string;
  status: 'Live' | 'In progress';
  /** Two or three sentences: what it is for. */
  intro: string;
  screenshots: readonly Screenshot[];
  decisions: readonly Decision[];
  tech: readonly string[];
  /** The parts of the architecture it uses; its card and its page link to them. */
  topics: readonly TopicId[];
  /** What building it taught. */
  learned: string;
  liveLinks: readonly LiveLink[];
}

const phone = (file: string, alt: string, caption: string): Screenshot => ({ src: `/images/${file}`, alt, caption, width: 780, height: 1560 });
const desktop = (file: string, alt: string, caption: string): Screenshot => ({ src: `/images/${file}`, alt, caption, width: 1600, height: 1000 });

/**
 * The products on the public site, in the order they are shown. An entry here
 * is all it takes: its page, its route and its line in the sitemap follow.
 * Screenshots show sample data only (`npx nx run learn-e2e:screenshots`,
 * `npx nx run travel-e2e:screenshots`, `npx nx run meals-e2e:screenshots`).
 */
export const PRODUCTS: readonly Product[] = [
  {
    id: 'meals',
    name: 'Meals',
    tagline: 'Two AI models recognise what is on the plate, a food table knows the calories',
    status: 'Live',
    intro:
      'A calorie counter with little typing: take a photo, correct what the AI suggests, confirm. One model runs on my own server, one at a provider, and the app is built to show which one is closer to the scales. It is where I learn to run, measure and replace AI models.',
    screenshots: [
      phone(
        'meals-check.webp',
        'A meal on a phone: a drawn plate, below it the suggested foods with their weights to correct',
        'The model suggests, a person decides',
      ),
      phone(
        'meals-models.webp',
        'The comparison of the hosted and the local model with their average error in calories',
        'Both models compared, with sample numbers',
      ),
      phone('meals-history.webp', 'The calories of each day of a month as bars', 'A month at a glance, with sample data'),
    ],
    decisions: [
      {
        title: 'Two models instead of one belief',
        problem: 'Is a small model on my own server good enough, or does it take a large hosted one? Opinions are plenty, numbers for this task were not.',
        choice:
          'Every photo goes to both, with the same picture and the same prompt. A meal can be marked as weighed, and those show how far each model is off. The price is two integrations and a small amount for each photo, until the numbers say which one stays.',
      },
      {
        title: 'The AI does not get the last word',
        problem: 'A language model answers with the same confidence whether it knows or guesses.',
        choice:
          'It only names foods and grams. The nutrients come from a food table with about 1,200 entries, unclear names become a choice instead of a guess, and a meal counts once a person has confirmed it. That is one more step for each meal, so correcting has to be quick.',
      },
      {
        title: 'Waiting is not an option',
        problem: 'The local model needs about a minute for a photo, and several photos queue. Nobody looks at a spinner that long.',
        choice:
          'A photo is saved at once and its estimate becomes a job in PostgreSQL, with a queue for each model, so the quick one never waits for the slow one. A restart loses nothing, and an event tells the open app when a result is there.',
      },
    ],
    tech: ['Qwen3.5', 'Ollama', 'Claude API', 'Structured outputs', 'Angular 22', 'NgRx SignalStore', 'PWA', 'Fastify', 'PostgreSQL', 'Docker'],
    topics: ['ai-models', 'ai-coding', 'permissions', 'live-access', 'micro-frontends', 'events', 'decisions'],
    learned:
      'With AI the model is the smaller part of the work. What makes it useful is around it: a narrow question, facts from a reliable source, and a way to measure.',
    liveLinks: [],
  },
  {
    id: 'learn',
    name: 'Learn',
    tagline: 'Vocabulary cards with real voices, on the phone and without a connection',
    status: 'Live',
    intro:
      'A language app for the words you actually come across, spoken by people rather than by a synthetic voice. It started with Moroccan Arabic and now teaches German too. Progress is kept for each learner, and a whole language can be saved for a flight.',
    screenshots: [
      phone('learn-card.webp', 'A vocabulary card on a phone with the word shukran and a button to show the answer', 'Guess first, then turn the card'),
      phone('learn-review.webp', 'A turned card with four buttons to rate how well the word was known', 'The rating decides when it comes back'),
      phone('learn-words.webp', 'The list of all words of a language with a search field and labels', 'All words, searchable and labelled'),
    ],
    decisions: [
      {
        title: 'Offline on purpose, not by accident',
        problem: 'A cache that keeps what was looked at last leaves gaps on a plane, and nobody notices before take-off.',
        choice:
          'The learner saves a whole language and sees that it is there: cards in IndexedDB, voices in Cache Storage. An HTTP interceptor answers from that copy when the network does not, so the stores that load the cards need no code for being offline. The price is a second copy that has to be cleared at logout.',
      },
      {
        title: 'Every interaction is an event',
        problem: 'Rating a card matters to the queue, to the list of cards and later to ratings made offline. One method would have to know them all.',
        choice:
          'Components dispatch what happened, reducers change state, handlers talk to the API (NgRx SignalStore Events). It is more code per feature, and in return a new consequence does not touch the existing ones.',
      },
      {
        title: 'Scheduling belongs to the server',
        problem: 'People learn on the computer and on the phone, and both have to agree on what is due.',
        choice:
          'The API schedules each review with FSRS, the algorithm Anki uses today, in one transaction with its log. The price: rating needs a connection. The same library could run in the browser, so rating offline stays possible later.',
      },
    ],
    tech: ['Angular 22', 'NgRx SignalStore', 'PWA', 'IndexedDB', 'Fastify', 'PostgreSQL', 'ffmpeg', 'FSRS'],
    topics: ['ai-coding', 'permissions', 'live-access', 'micro-frontends', 'offline', 'events', 'decisions'],
    learned: 'Offline is a product decision before it is a technical one: what matters is that people know what they have with them.',
    liveLinks: [],
  },
  {
    id: 'travel',
    name: 'Travel',
    tagline: 'Trips, photos and visa rules in one place',
    status: 'Live',
    intro:
      'A private travel journal: past and coming trips, a photo gallery with labels, and maps of the countries that can be entered without a visa or with an electronic one. The trips need a login, the maps are open to everyone.',
    screenshots: [
      desktop('travel-dashboard.webp', 'A table of trips by year with dates, duration and status', 'The dashboard, with sample trips'),
      desktop('travel-visa-free.webp', 'A list of countries next to a map with a marker on each of them', 'Countries without a visa'),
    ],
    decisions: [
      {
        title: 'Photos are prepared once',
        problem: 'Phones deliver large files in several formats, turned by a flag and with the place they were taken inside.',
        choice:
          'The API converts each upload before storing it: upright, at most 2000 pixels, WebP, without metadata. The original is not kept, which is the price for a fast gallery and pictures that do not give away a location.',
      },
      {
        title: 'The page asks, the server decides',
        problem: 'Hiding a button is not access control, but a button that only leads to an error is not good either.',
        choice:
          'The app asks the same decision point the API uses and shows only what an account may do. The API checks every request again, so the browser never has the last word.',
      },
      {
        title: 'Tests that do not age',
        problem: 'A page that says "in 31 days" fails its test tomorrow.',
        choice:
          'The end-to-end tests run in a real browser with a fixed clock and an API answered by the test. They need no database and see the same trips every time.',
      },
    ],
    tech: ['Angular 22', 'NgRx SignalStore', 'Leaflet', 'Fastify', 'sharp', 'PostgreSQL', 'Playwright'],
    topics: ['ai-coding', 'permissions', 'live-access', 'micro-frontends'],
    learned: 'Most of the quality of a gallery is decided at the upload, long before anyone opens it.',
    liveLinks: [
      { label: 'Visa-free countries', href: '/travel/visa-free' },
      { label: 'Countries with an e-visa', href: '/travel/e-visa' },
    ],
  },
];
