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
 * `npx nx run travel-e2e:screenshots`).
 */
export const PRODUCTS: readonly Product[] = [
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
          'The learner saves a whole language and sees that it is there: cards in IndexedDB, voices in Cache Storage. An HTTP interceptor answers from that copy when the network does not, so no store knows about offline. The price is a second copy that has to be cleared at logout.',
      },
      {
        title: 'Every interaction is an event',
        problem: 'Rating a card matters to the queue, to the statistics and later to ratings made offline. One method would have to know them all.',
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
    learned: 'Most of the quality of a gallery is decided at the upload, long before anyone opens it.',
    liveLinks: [
      { label: 'Visa-free countries', href: '/travel/visa-free' },
      { label: 'Countries with an e-visa', href: '/travel/e-visa' },
    ],
  },
  {
    id: 'platform',
    name: 'The platform',
    tagline: 'Independent apps, one login and one set of rules, on a single server',
    status: 'Live',
    intro:
      'Everything on this domain comes from one monorepo: several Angular apps, an API and a database, each in its own container behind one reverse proxy. It is where I try out architecture before I recommend it at work, and lasting decisions are written down with their alternatives.',
    screenshots: [
      desktop(
        'platform.webp',
        'Diagram: the browser reaches nginx, which passes requests on to the public site, the apps, the shared header and the API with its database',
        'One entrance, independent parts',
      ),
    ],
    decisions: [
      {
        title: 'Micro-frontends by address',
        problem: 'The apps should be built and deployed one by one, but feel like one site.',
        choice:
          'Each app owns a path and a container, and the reverse proxy joins them. At runtime they share only the header, a web component. The price is a page load when changing the app.',
      },
      {
        title: 'Permissions as relations',
        problem: '"Admin or not" stops working as soon as one person may learn this language and not that one.',
        choice:
          'Access follows from relations between people and things, as in Google Zanzibar, asked through the OpenID AuthZEN interface. Every route has to declare what it needs, otherwise the API does not start.',
      },
      {
        title: 'Rendering follows the audience',
        problem: 'Public pages must be readable for search engines and link previews; the apps behind the login never are.',
        choice:
          'These pages are turned into HTML when they are built, the apps render in the browser. No server renders pages, so there is nothing extra to run. The price is a deployment for every changed sentence.',
      },
    ],
    tech: ['Nx', 'Angular 22', 'TypeScript', 'Fastify', 'PostgreSQL', 'Docker Compose', 'nginx', 'GitHub Actions'],
    learned: 'Writing down the rejected alternatives is what makes a decision useful a year later.',
    liveLinks: [],
  },
];
