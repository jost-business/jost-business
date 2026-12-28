import type { Diagram, DiagramLine } from './diagram';

export type TopicId = 'permissions' | 'live-access' | 'micro-frontends' | 'offline' | 'events' | 'decisions';

/** A part of the architecture the products are built on. */
export interface ArchitectureTopic {
  /** Its address: /architecture/<id>. */
  id: TopicId;
  name: string;
  /** Its name in a row with others, on a product's card. */
  short: string;
  /** One line, on the card and in link previews. */
  tagline: string;
  /** Two or three sentences: what had to be solved. */
  intro: string;
  diagram: Diagram;
  /** How it works, step by step. */
  points: readonly { title: string; text: string }[];
  /** What else was possible, and why it was not chosen. */
  rejected: readonly { title: string; reason: string }[];
  /** What the choice costs. */
  price: string;
}

const arrow = (...points: DiagramLine['points']): DiagramLine => ({ points, arrow: true });
const line = (...points: DiagramLine['points']): DiagramLine => ({ points });

/** The whole at a glance, above the topics. */
export const ARCHITECTURE_OVERVIEW: Diagram = {
  alt: 'The browser reaches nginx, which joins the public site, Learn, Travel and Admin under one domain. The apps share a header, a web component. They call one API, which decides about access and reads and writes PostgreSQL.',
  caption: 'One entrance, independent apps, one place that decides',
  height: 440,
  boxes: [
    { x: 60, y: 4, width: 200, height: 50, title: 'Browser', text: 'computer or phone' },
    { x: 2, y: 88, width: 316, height: 52, title: 'nginx', text: 'one domain, a path for every app', kind: 'strong' },
    { x: 2, y: 174, width: 73, height: 52, title: 'Site', text: 'public' },
    { x: 83, y: 174, width: 73, height: 52, title: 'Learn', text: 'offline' },
    { x: 164, y: 174, width: 73, height: 52, title: 'Travel', text: 'maps' },
    { x: 245, y: 174, width: 73, height: 52, title: 'Admin', text: 'accounts' },
    { x: 2, y: 234, width: 316, height: 50, title: 'Shared header', text: 'a web component, loaded at runtime' },
    { x: 2, y: 318, width: 316, height: 52, title: 'API', text: 'one login, one place that decides', kind: 'strong' },
    { x: 60, y: 404, width: 200, height: 32, title: 'PostgreSQL' },
  ],
  lines: [arrow([160, 54], [160, 88]), arrow([160, 140], [160, 174]), arrow([160, 284], [160, 318]), arrow([160, 370], [160, 404])],
};

/**
 * What the products stand on, in the order it is shown. An entry here is all
 * it takes: its page, its route, its card and its line in the sitemap follow.
 * Every sentence describes what the code does today; when that changes, so
 * does the text.
 */
export const ARCHITECTURE_TOPICS: readonly ArchitectureTopic[] = [
  {
    id: 'permissions',
    name: 'Permissions as relations',
    short: 'Permissions',
    tagline: 'Who may do what follows from how people and things are related, not from a list of roles',
    intro:
      '"Admin or not" stops working as soon as one person may learn this language and not that one. Here access follows from relations between people and things (ReBAC), the model Google described with Zanzibar. One place decides, everything else only asks.',
    diagram: {
      alt: 'Mia is a learner of the set Moroccan Arabic, and the card shukran belongs to that set. From these two relations follows that Mia may see the card. The rule becomes one SQL expression that answers one question, many at once, or filters a list.',
      caption: 'Two facts in the database, one conclusion',
      height: 362,
      boxes: [
        { x: 2, y: 4, width: 130, height: 52, title: 'Mia', text: 'a person' },
        { x: 188, y: 4, width: 130, height: 52, title: 'shukran', text: 'a card' },
        { x: 40, y: 112, width: 240, height: 52, title: 'Moroccan Arabic', text: 'a set of cards', kind: 'strong' },
        { x: 2, y: 204, width: 316, height: 52, title: 'Mia may see the card', text: 'since a set shows its cards to its learners' },
        { x: 2, y: 296, width: 316, height: 62, title: 'One SQL expression', text: 'for one question, a batch or a list', kind: 'strong' },
      ],
      lines: [arrow([80, 56], [80, 112]), arrow([240, 56], [240, 112]), arrow([160, 164], [160, 204]), arrow([160, 256], [160, 296])],
      labels: [
        { x: 88, y: 88, text: 'learner of', align: 'start' },
        { x: 232, y: 88, text: 'belongs to', align: 'end' },
      ],
    },
    points: [
      {
        title: 'A model instead of scattered checks',
        text: 'Types, relations and permissions are written down in one model, in the terms OpenFGA uses: a card can be viewed by whoever can view its set, and a set by its learners and editors. Roles are only one more relation. Where a relation is not enough, a condition looks at the object itself, for example whether a trip already has a map.',
      },
      {
        title: 'Compiled into SQL',
        text: 'Each question is compiled into one boolean SQL expression over the tables the data lives in anyway. The same expression answers a single question, a batch in one query, and filters a list inside the database, so no list loads rows only to hide them. There is no second store of permissions that could drift from the data.',
      },
      {
        title: 'Forgetting is not possible',
        text: 'Every route of the API declares which permission it needs or that it is public. If one does not, the API refuses to start. Someone who may not even see an object gets "not found" instead of "forbidden", so the answer does not reveal what exists.',
      },
      {
        title: 'Tested as a table',
        text: 'All permissions stand in one matrix: use case by kind of caller. The tests ask the decision point every row for every caller and call every protected route as each of them. The table in the documentation is generated from the same data.',
      },
    ],
    rejected: [
      { title: 'Role checks in the routes', reason: 'The least code, but nothing notices a forgotten check, and "this language" does not fit into a role.' },
      {
        title: 'Permission strings per role (RBAC)',
        reason: 'Simple and widely known, but a string cannot name an object. Rules per language would end up as code beside the check.',
      },
      {
        title: 'OpenFGA or SpiceDB as a service',
        reason: 'The real product with its tools, but the relations would live in a second store that has to be kept consistent, for a handful of accounts.',
      },
    ],
    price:
      'The decision point is my own code, and its tests have to keep it honest. Its interface follows the OpenID AuthZEN standard, so a product like OpenFGA could replace that one module later without the routes noticing.',
  },
  {
    id: 'live-access',
    name: 'Access changes, live',
    short: 'Live access',
    tagline: 'A right that is taken away is gone in every open tab, without a reload',
    intro:
      'Many apps read the permissions at login and keep them until the next one. Whoever loses access then still sees pages they may no longer use. Here the API tells the open tabs the moment something changes.',
    diagram: {
      alt: 'Sequence: an admin removes a right in the API. The API sends "access-changed" to the open tab of the person concerned. The tab asks whether the login is still valid and what the person may do now, gets new answers, and its route guards decide again.',
      caption: 'From the click of the admin to the open tab',
      height: 340,
      boxes: [
        { x: 2, y: 4, width: 92, height: 36, title: 'Admin' },
        { x: 114, y: 4, width: 92, height: 36, title: 'API', kind: 'strong' },
        { x: 226, y: 4, width: 92, height: 36, title: 'Open tab' },
        { x: 130, y: 284, width: 188, height: 52, title: 'Guards decide again', text: 'without a reload' },
      ],
      lines: [
        {
          points: [
            [48, 40],
            [48, 270],
          ],
          dashed: true,
        },
        {
          points: [
            [160, 40],
            [160, 270],
          ],
          dashed: true,
        },
        {
          points: [
            [272, 40],
            [272, 270],
          ],
          dashed: true,
        },
        arrow([48, 84], [160, 84]),
        arrow([160, 124], [272, 124]),
        arrow([272, 164], [160, 164]),
        arrow([272, 204], [160, 204]),
        arrow([160, 244], [272, 244]),
        arrow([272, 244], [272, 284]),
      ],
      labels: [
        { x: 104, y: 76, text: 'takes a right' },
        { x: 216, y: 116, text: 'access-changed' },
        { x: 216, y: 156, text: 'still logged in?' },
        { x: 216, y: 196, text: 'what may I do?' },
        { x: 216, y: 236, text: 'new answers' },
      ],
    },
    points: [
      {
        title: 'A stream instead of asking again and again',
        text: 'Each open tab holds one connection on which only the server speaks (Server-Sent Events). When a role, a language or a password changes, or an account is deactivated, the API sends a short message to the tabs of exactly that account.',
      },
      {
        title: 'The message carries no rights',
        text: 'It only says that something changed. The tab then checks its session, throws away the answers it had remembered and asks again. In the apps the route guards decide anew, so a page that is no longer allowed is left.',
      },
      {
        title: 'A gap counts as a change',
        text: 'A tab that was cut off may have missed a message. So every reconnection is treated as if something had changed.',
      },
      {
        title: 'The browser only gets hints',
        text: 'What the page shows or hides is a courtesy. The API decides every request afresh, so an old tab can show too much for a moment but never do too much.',
      },
    ],
    rejected: [
      { title: 'Permissions inside a token', reason: 'Fast to check, but valid until the token expires, however much has changed since.' },
      { title: 'Asking every few seconds', reason: 'Simple, but almost every answer would be "nothing new", and the change still arrives late.' },
      {
        title: 'WebSockets',
        reason:
          'Made for both directions. Only the server has something to say here, and the browser reconnects an event stream by itself after a dropped connection.',
      },
    ],
    price:
      'Every tab keeps a connection open, and the list of them lives in the memory of the one API process. A second instance would need the change passed between them, for example through PostgreSQL LISTEN/NOTIFY.',
  },
  {
    id: 'micro-frontends',
    name: 'Micro-frontends by address',
    short: 'Micro-frontends',
    tagline: 'Every app is built and deployed on its own, and together they feel like one site',
    intro:
      'The apps should not have to wait for each other, but a visitor should not notice where one ends. The simplest boundary the web has is the address, so that is where the apps are divided.',
    diagram: {
      alt: 'nginx decides by address: / goes to the public site, /learn/ to the Learn app, /travel/ to Travel, /admin/ to Admin and /api/ to the API. Each is a container of its own. In the browser the apps share the header, a web component.',
      caption: 'The address decides which container answers',
      height: 412,
      boxes: [
        { x: 2, y: 4, width: 316, height: 52, title: 'nginx', text: 'the only door to the outside', kind: 'strong' },
        ...(
          [
            ['/', 'Public site', 'HTML, written at build'],
            ['/learn/', 'Learn', 'installable, offline'],
            ['/travel/', 'Travel', 'trips, photos, maps'],
            ['/admin/', 'Admin', 'accounts and rights'],
            ['/api/', 'API', 'Fastify, PostgreSQL'],
          ] as const
        ).flatMap(([address, title, text], row) => [
          { x: 28, y: 80 + row * 54, width: 84, height: 32, title: address },
          { x: 146, y: 73 + row * 54, width: 172, height: 46, title, text },
        ]),
        { x: 2, y: 356, width: 316, height: 52, title: 'Shared header', text: 'the apps load it in the browser', kind: 'strong' },
      ],
      lines: [
        line([12, 56], [12, 312]),
        ...[0, 1, 2, 3, 4].flatMap(row => [line([12, 96 + row * 54], [28, 96 + row * 54]), arrow([112, 96 + row * 54], [146, 96 + row * 54])]),
      ],
    },
    points: [
      {
        title: 'A path and a container for each app',
        text: 'nginx passes each address on to the app that owns it. An app can be rebuilt, updated or taken away while the others keep running, and an error in one does not reach the next.',
      },
      {
        title: 'Shared at runtime: only the header',
        text: 'The header is a web component the apps load in the browser. A change to it is deployed once and shows up in all of them, without building a single app again.',
      },
      {
        title: 'Shared at build time: the rest',
        text: 'Design tokens, the login and common types live in one monorepo. Rules in the linter say which part may use which, so a boundary is checked by a tool and not by good will.',
      },
      {
        title: 'Rendering follows the audience',
        text: 'These public pages are written as HTML when they are built, so search engines and link previews can read them. The apps behind the login render in the browser. None of the apps needs a server that renders its pages, so there is nothing extra to run.',
      },
    ],
    rejected: [
      { title: 'One large app', reason: 'No page loads in between, but every change builds and deploys everything, and the parts grow into each other.' },
      {
        title: 'Loading the apps into a shell (Module Federation)',
        reason: 'Smooth transitions, but all apps then have to agree on the versions of their frameworks at runtime. That pays off with many teams, not here.',
      },
    ],
    price: 'Changing the app is a page load, and each app brings its own copy of Angular. Inside an app nothing of that is noticeable.',
  },
  {
    id: 'offline',
    name: 'Offline as a decision',
    short: 'Offline',
    tagline: 'A whole language on the device, saved on purpose and visible before take-off',
    intro:
      'A cache that keeps whatever was looked at last leaves gaps, and nobody notices them before the plane is in the air. So being offline is something the learner decides here, and the app shows that it is ready.',
    diagram: {
      alt: 'The cards page asks as always. An HTTP interceptor passes the request to the API. If no answer comes, it takes the answer from the device, where cards lie in IndexedDB and voices in Cache Storage. They got there because the learner chose "Save for offline".',
      caption: 'The page asks the same way with and without a connection',
      height: 366,
      boxes: [
        { x: 60, y: 4, width: 200, height: 52, title: 'Cards page', text: 'asks as always' },
        { x: 40, y: 94, width: 240, height: 52, title: 'HTTP interceptor', text: 'finds who can answer', kind: 'strong' },
        { x: 2, y: 204, width: 136, height: 62, title: 'API', text: 'with a connection' },
        { x: 182, y: 204, width: 136, height: 62, title: 'The device', text: 'without one' },
        { x: 2, y: 310, width: 316, height: 52, title: 'Save for offline', text: 'copies all cards and voices, on purpose' },
      ],
      lines: [
        arrow([160, 56], [160, 94]),
        arrow([80, 146], [80, 204]),
        arrow([240, 146], [240, 204]),
        arrow([70, 266], [70, 310]),
        arrow([250, 310], [250, 266]),
      ],
      labels: [
        { x: 88, y: 180, text: 'first', align: 'start' },
        { x: 232, y: 180, text: 'no answer', align: 'end' },
      ],
    },
    points: [
      {
        title: 'Saved whole or not at all',
        text: 'The learner chooses a language and saves it. Cards go to IndexedDB, voices to Cache Storage, and the cards are written only once every voice is there. What the app calls saved can be played.',
      },
      {
        title: 'The pages do not know',
        text: 'An HTTP interceptor sits between the app and the network. When a request gets no answer at all, it answers from the saved copy, with the same filters as the API. A refusal from the server never counts as offline.',
      },
      {
        title: 'The copy belongs to a person',
        text: 'It is tied to an account. Logging out deletes it, also in other tabs, and a language someone may no longer learn is removed the next time the app is online.',
      },
    ],
    rejected: [
      {
        title: 'Only the cache of the service worker',
        reason: 'A few lines of configuration, but it holds what was seen, not what is needed, and it has no "saved" to show.',
      },
      {
        title: 'A service worker of my own',
        reason: 'Everything in one place below the app, but it would replace the update mechanism of Angular with one I have to maintain.',
      },
    ],
    price:
      'The app holds a second copy of the data and has to clear it reliably. Rating a card still needs a connection, because the schedule is calculated on the server. Adding that is the next step this design leaves room for.',
  },
  {
    id: 'events',
    name: 'Events instead of calls',
    short: 'Events',
    tagline: 'A page says what happened, and every part that cares reacts on its own',
    intro:
      'Rating a card changes the queue, the list of cards and the schedule on the server. If the button called all of them, it would have to know them all, and every new idea would change it again. In Learn it only says: a card was rated.',
    diagram: {
      alt: 'The review page reports the event "card rated". The queue reacts by showing the next card, and a handler sends the rating to the API. Its answer is the next event, "rating saved". The queue and the card list both react to it.',
      caption: 'One click, two events, four independent reactions',
      height: 418,
      boxes: [
        { x: 60, y: 4, width: 200, height: 50, title: 'Review page', text: 'says what happened' },
        { x: 40, y: 88, width: 240, height: 40, title: 'Event: card rated', kind: 'strong' },
        { x: 2, y: 168, width: 150, height: 52, title: 'Queue', text: 'shows the next card' },
        { x: 168, y: 168, width: 150, height: 52, title: 'Handler', text: 'calls the API' },
        { x: 40, y: 262, width: 278, height: 40, title: 'Event: rating saved', kind: 'strong' },
        { x: 2, y: 342, width: 150, height: 72, title: 'Queue', text: 'brings it back if due' },
        { x: 168, y: 342, width: 150, height: 72, title: 'Card list', text: 'has the new date' },
      ],
      lines: [
        arrow([160, 54], [160, 88]),
        arrow([77, 128], [77, 168]),
        arrow([243, 128], [243, 168]),
        arrow([243, 220], [243, 262]),
        arrow([77, 302], [77, 342]),
        arrow([243, 302], [243, 342]),
      ],
    },
    points: [
      {
        title: 'Components only report',
        text: 'A component dispatches what the user did, in the past tense: card rated, language chosen, page opened. It holds no logic about what follows.',
      },
      {
        title: 'State and side effects are apart',
        text: 'Reducers change the state and do nothing else, so they are pure functions and easy to test. Handlers talk to the API and report the outcome as the next event. Data flows in one direction.',
      },
      {
        title: 'New consequences do not touch old code',
        text: 'When the learner switches the language, the cards, the word list, the wishes, the recordings and the review queue all load anew. Each of them listens for itself, and the switch knows none of them.',
      },
    ],
    rejected: [
      {
        title: 'Methods on the store',
        reason: 'Less code and easier to follow by clicking through, and the other apps here work that way. But the method has to know every consequence.',
      },
      {
        title: 'The classic NgRx Store',
        reason: 'The same idea with more ceremony, and a second state library beside the SignalStore that is already in use.',
      },
    ],
    price:
      'More code for each feature, and "who reacts to this?" is answered by a search instead of a click. It pays off where one action has several consequences, so only Learn works this way and the simpler apps do not.',
  },
  {
    id: 'decisions',
    name: 'Decisions written down',
    short: 'Decisions',
    tagline: 'Every lasting decision has a page with its alternatives and its price',
    intro:
      'Code shows what was built, but not what was considered and dropped. A year later that is the question everyone asks. So each lasting decision here gets a short record: the situation, the options, the choice and what follows from it.',
    diagram: {
      alt: 'Timeline of selected decisions from December 2026. 13 December: Learn as its own app, state through events. 17 December: visitors browse shared cards, permissions as relations, and progress per person, which replaces the decision about visitors. 19 December: offline cards. 28 December: public pages, prerendered.',
      caption: 'A selection, December 2026. The dashed line leads to the decision that was replaced',
      height: 414,
      boxes: [
        { x: 62, y: 4, width: 232, height: 46, title: 'Learn as its own app', text: 'record 2' },
        { x: 62, y: 64, width: 232, height: 46, title: 'State through events', text: 'record 6' },
        { x: 62, y: 124, width: 232, height: 46, title: 'Visitors see shared cards', text: 'record 11, replaced', kind: 'faded' },
        { x: 62, y: 184, width: 232, height: 46, title: 'Permissions as relations', text: 'record 12', kind: 'strong' },
        { x: 62, y: 244, width: 232, height: 46, title: 'Progress for each person', text: 'record 13' },
        { x: 62, y: 304, width: 232, height: 46, title: 'Offline cards', text: 'record 18' },
        { x: 62, y: 364, width: 232, height: 46, title: 'Public pages, prerendered', text: 'record 20' },
      ],
      lines: [
        ...[0, 1, 2, 3, 4, 5].map(row => line([178, 50 + row * 60], [178, 64 + row * 60])),
        {
          points: [
            [294, 267],
            [312, 267],
            [312, 147],
            [294, 147],
          ],
          arrow: true,
          dashed: true,
        },
      ],
      labels: [
        { x: 52, y: 32, text: '13 Dec', align: 'end' },
        { x: 52, y: 152, text: '17 Dec', align: 'end' },
        { x: 52, y: 332, text: '19 Dec', align: 'end' },
        { x: 52, y: 392, text: '28 Dec', align: 'end' },
      ],
    },
    points: [
      {
        title: 'Criteria before options',
        text: 'A record first names what the options are judged by, then at least two real options with their advantages and drawbacks. The choice has to follow from the criteria, which makes it possible to disagree with it.',
      },
      {
        title: 'The price is part of it',
        text: 'The consequences include the bad ones. A decision without a drawback has usually not been thought through.',
      },
      {
        title: 'Replaced, not erased',
        text: 'When a decision no longer fits, a new record takes its place and the old one points to it. Smaller changes are added to the record they belong to. One decision was replaced on the day it was made, and why can still be read.',
      },
      {
        title: 'It lives beside the code',
        text: 'The records are plain text in the same repository and change together with what they describe. Whoever changes the code finds the reason next to it.',
      },
    ],
    rejected: [
      { title: 'A wiki', reason: 'Easy to write, but nobody opens it while changing the code, and it ages unseen.' },
      { title: 'Only commit messages', reason: 'They explain a change, but not the road that was not taken.' },
    ],
    price:
      'Time to write before the first line of code, and the discipline to do it for decisions that seem obvious today. Writing down the rejected alternatives is what makes a decision useful a year later.',
  },
];

/** The topics a product names, in their own order. */
export function topicsOf({ topics }: { topics: readonly TopicId[] }): readonly ArchitectureTopic[] {
  return ARCHITECTURE_TOPICS.filter(topic => topics.includes(topic.id));
}
