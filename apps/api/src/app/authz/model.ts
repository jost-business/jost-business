import type { Fragment, Sql } from 'postgres';
import { AUTHZ_ACTIONS, LEARN_LANGUAGE_CODES, type ResourceType, SITE } from '@jost/models';

/**
 * How a relation or permission is derived, as OpenFGA's modelling language
 * writes it (ADR 0012):
 *
 * - `{ direct: true }`: `define admin: [user]`, read from the relation's
 *   source table.
 * - `{ computed: 'admin' }`: `define can_create_trip: admin`.
 * - `{ from: 'parent', relation: 'admin' }`: `define can_edit: admin from parent`.
 * - `{ anyOf: [...] }`: `define can_view: learner or editor`.
 * - `{ everyone: true }`: `define can_view: [user:*]`.
 * - `{ condition: 'route_map_absent', of: ... }`: `... with route_map_absent`,
 *   the attribute part (ABAC). The condition reads the resource's own
 *   attributes from the database: the PDP looks facts up itself instead of
 *   trusting what the caller says about the resource.
 */
export type Rewrite =
  | { direct: true }
  | { computed: string }
  | { from: string; relation: string }
  | { anyOf: readonly Rewrite[] }
  | { everyone: true }
  | { condition: string; of: Rewrite };

/**
 * One type of the model. Relations are not copied into a tuple table: each
 * one says where its facts live in the domain tables, so there is one truth
 * and the foreign keys keep it consistent.
 *
 * Every function gets the object's id as a SQL expression (a parameter for a
 * single decision, a column for a list) and returns a boolean SQL expression.
 */
export interface TypeModel {
  /** Whether an object with this id exists. A decision on one that does not is always no. */
  exists(object: Fragment): Fragment;
  relations: Record<string, Rewrite>;
  /** Where the facts of `{ direct: true }` relations live. */
  sources?: Record<string, (object: Fragment, subject: string) => Fragment>;
  /** Relations to another object (tuplesets): its type and its id as SQL. */
  parents?: Record<string, { type: ResourceType; id(object: Fragment): Fragment }>;
  conditions?: Record<string, (object: Fragment) => Fragment>;
}

export type AuthzModel = Record<ResourceType, TypeModel>;

/** The apps a menu entry and a route guard can ask about. */
export const APPS = ['playground', 'admin', 'meals'] as const;

/**
 * The site's authorization model (ADR 0012). In OpenFGA's DSL:
 *
 *   type site
 *     relations
 *       define admin: [user]
 *       define can_view: [user:*]
 *       define can_create_trip: admin
 *       define can_create_account: admin
 *       define can_manage_labels: admin
 *   type app
 *     relations
 *       define parent: [site]
 *       define member: [user]
 *       define can_view: member or admin from parent
 *   type trip
 *     relations
 *       define parent: [site]
 *       define can_view: [user:*]
 *       define can_edit: admin from parent
 *       define can_add_route_map: can_edit with route_map_absent
 *       define can_replace_route_map: can_edit with route_map_present
 *   type set
 *     relations
 *       define parent: [site]
 *       define learner: [user]
 *       define editor: admin from parent
 *       define can_view: learner or editor
 *       define can_choose: learner or editor
 *       define can_join: [user:*]
 *       define can_capture: editor
 *       define srs_learner: [user]
 *       define can_learn: srs_learner
 *       define speaker: [user]
 *       define can_wish: learner or editor
 *       define can_record: speaker or editor
 *   type wish
 *     relations
 *       define parent: [set]
 *       define wisher: [user]
 *       define can_view: wisher or speaker from parent or editor from parent
 *       define can_withdraw: wisher or editor from parent
 *       define can_record: can_record from parent
 *   type source
 *     relations
 *       define parent: [set]
 *       define can_edit: editor from parent
 *   type card
 *     relations
 *       define parent: [set]
 *       define can_view: can_view from parent
 *       define can_learn: can_learn from parent
 *       define can_edit: editor from parent
 *   type user
 *     relations
 *       define parent: [site]
 *       define can_view_progress: admin from parent
 *       define can_manage: admin from parent
 *   type meal
 *     relations
 *       define parent: [site]
 *       define owner: [user]
 *       define can_view: owner or admin from parent
 *       define can_edit: owner
 *
 * A set is a language (ADR 0013): its learners are learn_set_members, those
 * of them with Learn SRS the members marked srs (ADR 0017), its speakers
 * learn_set_speakers (ADR 0014), and a card's, a recording's or a wish's set
 * is its language column. An app's members are the accounts an admin gave it
 * to; so far only Meals has any (meal_users).
 */
export function createModel(sql: Sql): AuthzModel {
  const site = { type: 'site', id: () => sql`${SITE.id}::text` } as const;
  const adminOfSite: Rewrite = { from: 'parent', relation: 'admin' };
  // Ids reach the PDP unchecked (the PEP runs before the schema): anything
  // but a UUID becomes NULL, which matches no row, instead of a cast error.
  // In a list filter it is an expression of the outer row: each lookup uses
  // the primary key, but per row (ADR 0013 notes the cost).
  const uuid = (object: Fragment) =>
    sql`(CASE WHEN ${object}::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN ${object}::text::uuid END)`;
  const learnerOrEditor: Rewrite = { anyOf: [{ computed: 'learner' }, { computed: 'editor' }] };

  return {
    site: {
      exists: object => sql`${object}::text = ${SITE.id}`,
      relations: {
        admin: { direct: true },
        can_view: { everyone: true },
        can_create_trip: { computed: 'admin' },
        can_create_account: { computed: 'admin' },
        can_manage_labels: { computed: 'admin' },
      },
      sources: {
        // A deactivated admin is no admin, also when the PDP is asked about
        // someone other than the caller (whose session would be refused anyway)
        admin: (object, subject) =>
          sql`(${object}::text = ${SITE.id} AND EXISTS (
            SELECT 1 FROM user_roles r JOIN users u ON u.id = r.user_id
            WHERE r.user_id = ${subject}::uuid AND r.role = 'admin' AND u.disabled_at IS NULL))`,
      },
    },
    app: {
      exists: object => sql`${object}::text = ANY(${APPS as unknown as string[]}::text[])`,
      relations: { member: { direct: true }, can_view: { anyOf: [{ computed: 'member' }, adminOfSite] } },
      sources: {
        member: (object, subject) => sql`(${object}::text = 'meals' AND EXISTS (SELECT 1 FROM meal_users WHERE user_id = ${subject}::uuid))`,
      },
      parents: { parent: site },
    },
    trip: {
      exists: object => sql`EXISTS (SELECT 1 FROM trips WHERE id = ${object}::text)`,
      relations: {
        can_view: { everyone: true },
        can_edit: adminOfSite,
        can_add_route_map: { condition: 'route_map_absent', of: { computed: 'can_edit' } },
        can_replace_route_map: { condition: 'route_map_present', of: { computed: 'can_edit' } },
      },
      parents: { parent: site },
      conditions: {
        route_map_absent: object => sql`EXISTS (SELECT 1 FROM trips WHERE id = ${object}::text AND route_map IS NULL)`,
        route_map_present: object => sql`EXISTS (SELECT 1 FROM trips WHERE id = ${object}::text AND route_map IS NOT NULL)`,
      },
    },
    set: {
      exists: object => sql`${object}::text = ANY(${LEARN_LANGUAGE_CODES}::text[])`,
      relations: {
        learner: { direct: true },
        editor: adminOfSite,
        can_view: learnerOrEditor,
        can_choose: learnerOrEditor,
        // Every account picks the languages it learns (ADR 0019); the admin may still assign them
        can_join: { everyone: true },
        can_capture: { computed: 'editor' },
        // Learn SRS is the admin's to grant per learner (ADR 0017); seeing the cards is not
        srs_learner: { direct: true },
        can_learn: { computed: 'srs_learner' },
        speaker: { direct: true },
        can_wish: learnerOrEditor,
        can_record: { anyOf: [{ computed: 'speaker' }, { computed: 'editor' }] },
      },
      sources: {
        learner: (object, subject) => sql`EXISTS (SELECT 1 FROM learn_set_members WHERE user_id = ${subject}::uuid AND language = ${object}::text)`,
        srs_learner: (object, subject) => sql`EXISTS (SELECT 1 FROM learn_set_members WHERE user_id = ${subject}::uuid AND language = ${object}::text AND srs)`,
        speaker: (object, subject) => sql`EXISTS (SELECT 1 FROM learn_set_speakers WHERE user_id = ${subject}::uuid AND language = ${object}::text)`,
      },
      parents: { parent: site },
    },
    source: {
      exists: object => sql`EXISTS (SELECT 1 FROM learn_sources WHERE id = ${uuid(object)})`,
      relations: { can_edit: { from: 'parent', relation: 'editor' } },
      parents: { parent: { type: 'set', id: object => sql`(SELECT language FROM learn_sources WHERE id = ${uuid(object)})` } },
    },
    card: {
      exists: object => sql`EXISTS (SELECT 1 FROM learn_cards WHERE id = ${uuid(object)})`,
      relations: {
        can_view: { from: 'parent', relation: 'can_view' },
        can_learn: { from: 'parent', relation: 'can_learn' },
        can_edit: { from: 'parent', relation: 'editor' },
      },
      parents: { parent: { type: 'set', id: object => sql`(SELECT language FROM learn_cards WHERE id = ${uuid(object)})` } },
    },
    wish: {
      exists: object => sql`EXISTS (SELECT 1 FROM learn_word_wishes WHERE id = ${uuid(object)})`,
      relations: {
        wisher: { direct: true },
        // A learner sees only what they asked for: another's wish, written
        // ahead with its word, would give away the cards to come
        can_view: {
          anyOf: [{ computed: 'wisher' }, { from: 'parent', relation: 'speaker' }, { from: 'parent', relation: 'editor' }],
        },
        can_withdraw: { anyOf: [{ computed: 'wisher' }, { from: 'parent', relation: 'editor' }] },
        can_record: { from: 'parent', relation: 'can_record' },
      },
      sources: {
        wisher: (object, subject) => sql`EXISTS (SELECT 1 FROM learn_word_wishes WHERE id = ${uuid(object)} AND wished_by = ${subject}::uuid)`,
      },
      parents: { parent: { type: 'set', id: object => sql`(SELECT language FROM learn_word_wishes WHERE id = ${uuid(object)})` } },
    },
    user: {
      exists: object => sql`EXISTS (SELECT 1 FROM users WHERE id = ${uuid(object)})`,
      // Every account is of the one site; its admins look after them all
      relations: { can_view_progress: adminOfSite, can_manage: adminOfSite },
      parents: { parent: site },
    },
    meal: {
      exists: object => sql`EXISTS (SELECT 1 FROM meals WHERE id = ${uuid(object)})`,
      relations: {
        owner: { direct: true },
        can_view: { anyOf: [{ computed: 'owner' }, adminOfSite] },
        // An admin sees what others ate but does not correct it
        can_edit: { computed: 'owner' },
      },
      sources: {
        owner: (object, subject) => sql`EXISTS (SELECT 1 FROM meals WHERE id = ${uuid(object)} AND owner_id = ${subject}::uuid)`,
      },
      parents: { parent: site },
    },
  };
}

/**
 * Whether the model is complete: every action of the catalog is defined, and
 * every relation it refers to exists. Run at startup and in the tests, so a
 * typo fails before the first request does.
 */
export function modelProblems(model: AuthzModel): string[] {
  const problems: string[] = [];
  for (const [type, actions] of Object.entries(AUTHZ_ACTIONS) as [ResourceType, readonly string[]][]) {
    for (const action of actions) {
      if (!model[type].relations[action]) problems.push(`${type}#${action} is in the catalog but not in the model`);
    }
  }
  for (const [type, definition] of Object.entries(model) as [ResourceType, TypeModel][]) {
    for (const [relation, rewrite] of Object.entries(definition.relations)) {
      problems.push(...rewriteProblems(model, type, relation, rewrite));
    }
  }
  return problems;
}

function rewriteProblems(model: AuthzModel, type: ResourceType, relation: string, rewrite: Rewrite): string[] {
  const where = `${type}#${relation}`;
  if ('direct' in rewrite) return model[type].sources?.[relation] ? [] : [`${where} is direct but has no source`];
  if ('computed' in rewrite) return model[type].relations[rewrite.computed] ? [] : [`${where} refers to ${type}#${rewrite.computed}, which does not exist`];
  if ('from' in rewrite) {
    const parent = model[type].parents?.[rewrite.from];
    if (!parent) return [`${where} goes through ${rewrite.from}, which ${type} does not have`];
    return model[parent.type].relations[rewrite.relation] ? [] : [`${where} refers to ${parent.type}#${rewrite.relation}, which does not exist`];
  }
  if ('anyOf' in rewrite) return rewrite.anyOf.flatMap(part => rewriteProblems(model, type, relation, part));
  if ('condition' in rewrite) {
    const own = model[type].conditions?.[rewrite.condition] ? [] : [`${where} uses the condition ${rewrite.condition}, which ${type} does not have`];
    return [...own, ...rewriteProblems(model, type, relation, rewrite.of)];
  }
  return [];
}
