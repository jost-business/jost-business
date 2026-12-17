import type { ActionName, ResourceType } from '@jost/models';

/** Who asks. Visitors have no subject: the PDP says no to them, and only public routes serve them. */
export type Who = 'visitor' | 'user' | 'admin';
export const EVERYONE: readonly Who[] = ['visitor', 'user', 'admin'];

/** Objects the matrix test creates before it asks. */
export const FIXTURES = {
  trip: 'matrix-trip',
  tripWithRouteMap: 'matrix-trip-with-map',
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
    allowed: ['user', 'admin'],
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
    allowed: ['user', 'admin'],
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
    useCase: 'Browse and learn the cards of a set',
    action: 'can_view',
    resource: { type: 'set', id: 'darija' },
    allowed: ['admin'],
    derivedFrom: '`editor`',
  },
  {
    useCase: 'Capture cards for a set, edit them',
    action: 'can_capture',
    resource: { type: 'set', id: 'darija' },
    allowed: ['admin'],
    derivedFrom: '`editor` (= `admin from parent`)',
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
];

export const MATRIX_START = '<!-- authz-matrix:start (generated from apps/api/src/app/authz/matrix.ts) -->';
export const MATRIX_END = '<!-- authz-matrix:end -->';

/** The matrix as the Markdown table in ADR 0012, between its markers. */
export function matrixMarkdown(rows: readonly MatrixRow[] = MATRIX): string {
  const mark = (row: MatrixRow, who: Who) => (row.allowed.includes(who) ? '✓' : '–');
  const lines = [
    '| Use case | Action | Resource | Visitor | User | Admin | Derived from |',
    '| --- | --- | --- | :-: | :-: | :-: | --- |',
    ...rows
      .map(row =>
        [
          row.useCase,
          `\`${row.action}\``,
          `\`${row.resource.type}:${row.resource.id}\``,
          mark(row, 'visitor'),
          mark(row, 'user'),
          mark(row, 'admin'),
          row.derivedFrom,
        ].join(' | '),
      )
      .map(line => `| ${line} |`),
  ];
  return [MATRIX_START, '', ...lines, '', MATRIX_END].join('\n');
}
