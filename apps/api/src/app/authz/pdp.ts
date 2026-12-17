import type { Fragment, Sql } from 'postgres';
import { type ActionName, type Decision, type EvaluationRequest, isActionOf, isResourceType, type ResourceType, type Subject } from '@jost/models';
import { type AuthzModel, createModel, modelProblems, type Rewrite } from './model';

/** Deeper than any path through the model; stops a cycle someone writes into it. */
const MAX_DEPTH = 12;

/**
 * The Policy Decision Point (ADR 0012): answers "may this subject do this
 * action on this resource?" from the model in model.ts. Routes never ask it
 * themselves: the PEP in plugins/authz.ts does, from each route's declared
 * action and resource.
 *
 * Shaped like the AuthZEN Authorization API and async, so OpenFGA or another
 * PDP could take its place without the routes noticing.
 *
 * A permission is compiled into one boolean SQL expression over the domain
 * tables. The same expression answers one question (with the id as a
 * parameter), a batch in one round trip, and filters a list (with the id as a
 * column), so a list never loads rows it then hides.
 */
export interface Pdp {
  evaluate(request: EvaluationRequest): Promise<Decision>;
  /** All answers in one query, in the order asked. */
  evaluations(requests: readonly EvaluationRequest[]): Promise<Decision[]>;
  /**
   * The SQL form of AuthZEN's resource search: a condition that holds for
   * the rows of `type` whose id (the column given) the subject may act on.
   * Qualify the column (`sql\`t.id\``): the model's own subqueries use the
   * plain table names, and an unqualified `id` would mean theirs.
   */
  filter<T extends ResourceType>(subject: Subject | null, action: ActionName, type: T, id: Fragment): Fragment;
}

export function createPdp(sql: Sql, model: AuthzModel = createModel(sql)): Pdp {
  const problems = modelProblems(model);
  if (problems.length > 0) throw new Error(`The authorization model is broken:\n${problems.join('\n')}`);

  function relation(type: ResourceType, name: string, object: Fragment, subject: string, depth: number): Fragment {
    if (depth > MAX_DEPTH) throw new Error(`The authorization model loops at ${type}#${name}`);
    const rewrite = model[type].relations[name];
    if (!rewrite) throw new Error(`${type}#${name} is not in the model`);
    return compile(type, name, rewrite, object, subject, depth);
  }

  function compile(type: ResourceType, name: string, rewrite: Rewrite, object: Fragment, subject: string, depth: number): Fragment {
    const definition = model[type];
    if ('direct' in rewrite) return (definition.sources?.[name] as NonNullable<typeof definition.sources>[string])(object, subject);
    if ('computed' in rewrite) return relation(type, rewrite.computed, object, subject, depth + 1);
    if ('from' in rewrite) {
      const parent = definition.parents?.[rewrite.from] as NonNullable<typeof definition.parents>[string];
      return relation(parent.type, rewrite.relation, parent.id(object), subject, depth + 1);
    }
    if ('anyOf' in rewrite) {
      return rewrite.anyOf.map(part => compile(type, name, part, object, subject, depth)).reduce((left, right) => sql`(${left} OR ${right})`);
    }
    if ('condition' in rewrite) {
      const condition = definition.conditions?.[rewrite.condition] as NonNullable<typeof definition.conditions>[string];
      return sql`(${compile(type, name, rewrite.of, object, subject, depth)} AND ${condition(object)})`;
    }
    return sql`TRUE`;
  }

  /** The decision as SQL, or null when the answer is no without asking the database. */
  function decision(subject: Subject | null, action: string, type: string, object: Fragment): Fragment | null {
    // Visitors have no permission at all; routes they may use are public
    if (!subject || subject.type !== 'user') return null;
    // Asking about something the model does not know is a no, not an error
    if (!isResourceType(type) || !isActionOf(type, action)) return null;
    return sql`(${model[type].exists(object)} AND ${relation(type, action, object, subject.id, 0)})`;
  }

  async function evaluations(requests: readonly EvaluationRequest[]): Promise<Decision[]> {
    const compiled = requests.map(({ subject, action, resource }) => decision(subject, action.name, resource.type, sql`${resource.id}`));
    const asked = compiled.flatMap((expression, index) => (expression ? [sql`(${expression}) IS TRUE AS ${sql(`d${index}`)}`] : []));
    if (asked.length === 0) return requests.map(() => ({ decision: false }));
    const [row] = await sql<Record<string, boolean>[]>`SELECT ${asked.reduce((left, right) => sql`${left}, ${right}`)}`;
    return compiled.map((_, index) => ({ decision: row[`d${index}`] === true }));
  }

  return {
    evaluations,
    async evaluate(request) {
      const [answer] = await evaluations([request]);
      return answer;
    },
    filter(subject, action, type, id) {
      return decision(subject, action, type, id) ?? sql`FALSE`;
    },
  };
}
