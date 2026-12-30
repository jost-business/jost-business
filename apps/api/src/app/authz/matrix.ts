import type { ActionName, ResourceType } from '@jost/models';

/**
 * Who asks. Visitors have no subject: the PDP says no to them, and only
 * public routes serve them. A user learns another set (German), a learner
 * the Darija set the rows ask about, without Learn SRS, an SRS learner the
 * same set with it (ADR 0017), a speaker speaks Darija and learns nothing
 * (ADR 0014), an eater has the Meals app and owns the meal the rows ask
 * about; the admin learns neither set and was not given Meals.
 */
export type Who = 'visitor' | 'user' | 'learner' | 'srsLearner' | 'speaker' | 'eater' | 'admin';
export const EVERYONE: readonly Who[] = ['visitor', 'user', 'learner', 'srsLearner', 'speaker', 'eater', 'admin'];

/** Objects the matrix test creates before it asks. */
export const FIXTURES = {
  trip: 'matrix-trip',
  tripWithRouteMap: 'matrix-trip-with-map',
  source: '00000000-0000-4000-8000-00000000a001',
  card: '00000000-0000-4000-8000-00000000c001',
  /** A Darija wish of the learner. */
  wish: '00000000-0000-4000-8000-00000000d001',
  /** An account the admin rows act on: never one of the callers. */
  user: '00000000-0000-4000-8000-00000000e001',
  /** A meal of the eater. */
  meal: '00000000-0000-4000-8000-00000000f001',
} as const;

export interface MatrixRow {
  useCase: string;
  action: ActionName;
  resource: { type: ResourceType; id: string };
  /** Who gets yes. Everyone else gets no. */
  allowed: readonly Who[];
  /** How the model derives it, for readers of the ADR. */
  derivedFrom: string;
}

/**
 * The permission table (ADR 0012) as data: the matrix test asks the PDP every
 * row for every kind of caller and calls every authorized route as each of
 * them, and the table in the ADR is generated from it
 * (`UPDATE_AUTHZ_MATRIX=1 npx nx test api`), so tests and docs cannot drift apart.
 */
export const MATRIX: readonly MatrixRow[] = [
  {
    useCase: 'See the site',
    action: 'can_view',
    resource: { type: 'site', id: 'jost' },
    allowed: ['user', 'learner', 'srsLearner', 'speaker', 'eater', 'admin'],
    derivedFrom: '`[user:*]`',
  },
  {
    useCase: 'New trip',
    action: 'can_create_trip',
    resource: { type: 'site', id: 'jost' },
    allowed: ['admin'],
    derivedFrom: '`admin`',
  },
  {
    useCase: 'See a trip',
    action: 'can_view',
    resource: { type: 'trip', id: FIXTURES.trip },
    allowed: ['user', 'learner', 'srsLearner', 'speaker', 'eater', 'admin'],
    derivedFrom: '`[user:*]`',
  },
  {
    useCase: 'Edit a trip, add / delete / reorder / label photos',
    action: 'can_edit',
    resource: { type: 'trip', id: FIXTURES.trip },
    allowed: ['admin'],
    derivedFrom: '`admin from parent`',
  },
  {
    useCase: 'Add a route map (the trip has none)',
    action: 'can_add_route_map',
    resource: { type: 'trip', id: FIXTURES.trip },
    allowed: ['admin'],
    derivedFrom: '`can_edit with route_map_absent`',
  },
  {
    useCase: 'Add a route map (the trip has one)',
    action: 'can_add_route_map',
    resource: { type: 'trip', id: FIXTURES.tripWithRouteMap },
    allowed: [],
    derivedFrom: '`can_edit with route_map_absent`',
  },
  {
    useCase: 'Replace a route map (the trip has one)',
    action: 'can_replace_route_map',
    resource: { type: 'trip', id: FIXTURES.tripWithRouteMap },
    allowed: ['admin'],
    derivedFrom: '`can_edit with route_map_present`',
  },
  {
    useCase: 'Replace a route map (the trip has none)',
    action: 'can_replace_route_map',
    resource: { type: 'trip', id: FIXTURES.trip },
    allowed: [],
    derivedFrom: '`can_edit with route_map_present`',
  },
  {
    useCase: 'Open Playground',
    action: 'can_view',
    resource: { type: 'app', id: 'playground' },
    allowed: ['admin'],
    derivedFrom: '`admin from parent`',
  },
  {
    useCase: 'Open Admin',
    action: 'can_view',
    resource: { type: 'app', id: 'admin' },
    allowed: ['admin'],
    derivedFrom: '`admin from parent`',
  },
  {
    useCase: 'Open a set: its cards, listening, words (each card checked as below)',
    action: 'can_view',
    resource: { type: 'set', id: 'darija' },
    allowed: ['learner', 'srsLearner', 'admin'],
    derivedFrom: '`learner or editor`',
  },
  {
    useCase: 'Choose a language',
    action: 'can_choose',
    resource: { type: 'set', id: 'darija' },
    allowed: ['learner', 'srsLearner', 'admin'],
    derivedFrom: '`learner or editor`',
  },
  {
    useCase: 'Learn a language or stop learning it (at least one stays)',
    action: 'can_join',
    resource: { type: 'set', id: 'darija' },
    allowed: ['user', 'learner', 'srsLearner', 'speaker', 'eater', 'admin'],
    derivedFrom: '`[user:*]`',
  },
  {
    useCase: 'Learn SRS in a set: its review queue and practice',
    action: 'can_learn',
    resource: { type: 'set', id: 'darija' },
    allowed: ['srsLearner'],
    derivedFrom: '`srs_learner`',
  },
  {
    useCase: 'Capture: list, record and cut cards for a set',
    action: 'can_capture',
    resource: { type: 'set', id: 'darija' },
    allowed: ['admin'],
    derivedFrom: '`editor` (= `admin from parent`)',
  },
  {
    useCase: 'Cut cards from, change, label, mark done or delete a recording',
    action: 'can_edit',
    resource: { type: 'source', id: FIXTURES.source },
    allowed: ['admin'],
    derivedFrom: '`editor from parent`',
  },
  {
    useCase: 'See a card in the lists, hear its clip',
    action: 'can_view',
    resource: { type: 'card', id: FIXTURES.card },
    allowed: ['learner', 'srsLearner', 'admin'],
    derivedFrom: '`can_view from parent`',
  },
  {
    useCase: 'Rate a card (Learn SRS); in the review queue and practice',
    action: 'can_learn',
    resource: { type: 'card', id: FIXTURES.card },
    allowed: ['srsLearner'],
    derivedFrom: '`can_learn from parent`',
  },
  {
    useCase: 'Edit a card, label words',
    action: 'can_edit',
    resource: { type: 'card', id: FIXTURES.card },
    allowed: ['admin'],
    derivedFrom: '`editor from parent`',
  },
  {
    useCase: 'Wish for words in a set, see the wishes one asked for',
    action: 'can_wish',
    resource: { type: 'set', id: 'darija' },
    allowed: ['learner', 'srsLearner', 'admin'],
    derivedFrom: '`learner or editor`',
  },
  {
    useCase: "Record a set's wishes as cards",
    action: 'can_record',
    resource: { type: 'set', id: 'darija' },
    allowed: ['speaker', 'admin'],
    derivedFrom: '`speaker or editor`',
  },
  {
    useCase: 'See a wish (the learner wished it)',
    action: 'can_view',
    resource: { type: 'wish', id: FIXTURES.wish },
    allowed: ['learner', 'speaker', 'admin'],
    derivedFrom: '`wisher or speaker from parent or editor from parent`',
  },
  {
    useCase: 'Withdraw a wish (the learner wished it)',
    action: 'can_withdraw',
    resource: { type: 'wish', id: FIXTURES.wish },
    allowed: ['learner', 'admin'],
    derivedFrom: '`wisher or editor from parent`',
  },
  {
    useCase: 'Record a wish: it becomes a card',
    action: 'can_record',
    resource: { type: 'wish', id: FIXTURES.wish },
    allowed: ['speaker', 'admin'],
    derivedFrom: '`can_record from parent`',
  },
  {
    useCase: 'Create, rename and delete labels (shared by all sets)',
    action: 'can_manage_labels',
    resource: { type: 'site', id: 'jost' },
    allowed: ['admin'],
    derivedFrom: '`admin`',
  },
  {
    useCase: 'Create accounts',
    action: 'can_create_account',
    resource: { type: 'site', id: 'jost' },
    allowed: ['admin'],
    derivedFrom: '`admin`',
  },
  {
    useCase: "See an account's learning progress",
    action: 'can_view_progress',
    resource: { type: 'user', id: FIXTURES.user },
    allowed: ['admin'],
    derivedFrom: '`admin from parent`',
  },
  {
    useCase: 'Change name, admin role, sets, password; deactivate and reactivate',
    action: 'can_manage',
    resource: { type: 'user', id: FIXTURES.user },
    allowed: ['admin'],
    derivedFrom: '`admin from parent`',
  },
  {
    useCase: 'Open Meals: own days, add a meal, search foods, daily goal',
    action: 'can_view',
    resource: { type: 'app', id: 'meals' },
    allowed: ['eater', 'admin'],
    derivedFrom: '`member or admin from parent`',
  },
  {
    useCase: 'See a meal, its photo and its estimates (the eater ate it)',
    action: 'can_view',
    resource: { type: 'meal', id: FIXTURES.meal },
    allowed: ['eater', 'admin'],
    derivedFrom: '`owner or admin from parent`',
  },
  {
    useCase: 'Confirm, change, repeat or delete a meal, estimate it again (the eater ate it)',
    action: 'can_edit',
    resource: { type: 'meal', id: FIXTURES.meal },
    allowed: ['eater'],
    derivedFrom: '`owner`',
  },
];

export const MATRIX_START = '<!-- authz-matrix:start (generated from apps/api/src/app/authz/matrix.ts) -->';
export const MATRIX_END = '<!-- authz-matrix:end -->';

/** The matrix as the Markdown table in ADR 0012, between its markers. */
export function matrixMarkdown(rows: readonly MatrixRow[] = MATRIX): string {
  const mark = (row: MatrixRow, who: Who) => (row.allowed.includes(who) ? '✓' : '–');
  const lines = [
    '| Use case | Action | Resource | Visitor | User of another set | Learner of the set | SRS learner of the set | Speaker of the set | Has Meals | Admin | Derived from |',
    '| --- | --- | --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | --- |',
    ...rows
      .map(row =>
        [
          row.useCase,
          `\`${row.action}\``,
          `\`${row.resource.type}:${row.resource.id}\``,
          mark(row, 'visitor'),
          mark(row, 'user'),
          mark(row, 'learner'),
          mark(row, 'srsLearner'),
          mark(row, 'speaker'),
          mark(row, 'eater'),
          mark(row, 'admin'),
          row.derivedFrom,
        ].join(' | '),
      )
      .map(line => `| ${line} |`),
  ];
  return [MATRIX_START, '', ...lines, '', MATRIX_END].join('\n');
}
