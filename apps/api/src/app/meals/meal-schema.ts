import { ESTIMATOR_NAMES, MAX_GOAL_KCAL, MAX_HINT_LENGTH, MAX_ITEM_GRAMS, MAX_MEAL_ITEMS, MIN_GOAL_KCAL, NUTRIENTS } from '@jost/models';

export const mealIdParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } } as const;
export const daySchema = { type: 'string', format: 'date' } as const;

const textOrNull = { type: ['string', 'null'] } as const;
const integerOrNull = { type: ['integer', 'null'] } as const;

/** Only the values there are: one that is missing stays missing. */
const valuesSchema = {
  type: 'object',
  additionalProperties: false,
  properties: Object.fromEntries(NUTRIENTS.map(({ key }) => [key, { type: 'number' }])),
} as const;

export const foodSchema = {
  type: 'object',
  required: ['id', 'name', 'values'],
  properties: { id: { type: 'integer' }, name: { type: 'string' }, values: valuesSchema },
} as const;

const estimateSchema = {
  type: 'object',
  required: ['estimator', 'model', 'status', 'foods', 'durationMs', 'costUsd'],
  properties: {
    estimator: { type: 'string' },
    model: { type: 'string' },
    status: { type: 'string' },
    foods: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'grams', 'food', 'alternatives'],
        properties: {
          name: { type: 'string' },
          grams: { type: 'integer' },
          food: { anyOf: [foodSchema, { type: 'null' }] },
          remembered: foodSchema,
          alternatives: { type: 'array', items: foodSchema },
        },
      },
    },
    durationMs: integerOrNull,
    costUsd: { type: ['number', 'null'] },
  },
} as const;

export const mealSchema = {
  type: 'object',
  required: ['id', 'eatenAt', 'eatenOn', 'hint', 'status', 'weighed', 'items', 'estimates', 'version', 'canEdit'],
  properties: {
    id: { type: 'string' },
    eatenAt: { type: 'string' },
    eatenOn: { type: 'string' },
    hint: textOrNull,
    status: { type: 'string' },
    weighed: { type: 'boolean' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['foodId', 'name', 'grams', 'values', 'suggestedName', 'suggestedGrams'],
        properties: {
          foodId: integerOrNull,
          name: { type: 'string' },
          grams: { type: 'integer' },
          values: valuesSchema,
          suggestedName: textOrNull,
          suggestedGrams: integerOrNull,
        },
      },
    },
    estimates: { type: 'array', items: estimateSchema },
    version: { type: 'integer' },
    canEdit: { type: 'boolean' },
  },
} as const;

export const mealDaySchema = {
  type: 'object',
  required: ['date', 'goalKcal', 'meals'],
  properties: { date: { type: 'string' }, goalKcal: integerOrNull, meals: { type: 'array', items: mealSchema } },
} as const;

const numberOrNull = { type: ['number', 'null'] } as const;

export const measuredMealSchema = {
  type: 'object',
  required: ['id', 'eatenOn', 'kcal', 'sugar', 'estimates'],
  properties: {
    id: { type: 'string' },
    eatenOn: { type: 'string' },
    kcal: numberOrNull,
    sugar: numberOrNull,
    estimates: {
      type: 'array',
      items: {
        type: 'object',
        required: ['estimator', 'model', 'promptVersion', 'photoEdge', 'status', 'kcal', 'sugar', 'durationMs', 'costUsd'],
        properties: {
          estimator: { type: 'string' },
          model: { type: 'string' },
          promptVersion: textOrNull,
          photoEdge: integerOrNull,
          status: { type: 'string' },
          kcal: numberOrNull,
          sugar: numberOrNull,
          durationMs: integerOrNull,
          costUsd: numberOrNull,
        },
      },
    },
  },
} as const;

export const daySummarySchema = {
  type: 'object',
  required: ['date', 'goalKcal', 'checked', 'open', 'totals'],
  properties: {
    date: { type: 'string' },
    goalKcal: integerOrNull,
    checked: { type: 'integer' },
    open: { type: 'integer' },
    totals: {
      type: 'object',
      required: NUTRIENTS.map(({ key }) => key),
      properties: Object.fromEntries(
        NUTRIENTS.map(({ key }) => [
          key,
          { type: 'object', required: ['amount', 'missing'], properties: { amount: numberOrNull, missing: { type: 'integer' } } },
        ]),
      ),
    },
  },
} as const;

/** The text fields sent before the photo; multipart skips the body schema, so the route checks them with this. */
export const mealFieldsSchema = {
  type: 'object',
  required: ['id', 'eatenAt', 'eatenOn'],
  additionalProperties: false,
  properties: {
    id: { type: 'string', format: 'uuid' },
    eatenAt: { type: 'string', format: 'date-time' },
    eatenOn: daySchema,
    hint: { type: 'string', maxLength: MAX_HINT_LENGTH },
  },
} as const;

export const mealCopySchema = {
  type: 'object',
  required: ['id', 'eatenAt', 'eatenOn'],
  additionalProperties: false,
  properties: { id: { type: 'string', format: 'uuid' }, eatenAt: { type: 'string', format: 'date-time' }, eatenOn: daySchema },
} as const;

const grams = { type: 'integer', minimum: 1, maximum: MAX_ITEM_GRAMS } as const;

export const mealConfirmSchema = {
  type: 'object',
  required: ['items', 'weighed', 'version'],
  additionalProperties: false,
  properties: {
    items: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_MEAL_ITEMS,
      items: {
        type: 'object',
        required: ['foodId', 'grams'],
        additionalProperties: false,
        properties: { foodId: { type: 'integer' }, grams, suggestedName: { type: 'string', minLength: 1, maxLength: 100 }, suggestedGrams: grams },
      },
    },
    weighed: { type: 'boolean' },
    version: { type: 'integer', minimum: 0 },
    filledFrom: { type: 'string', enum: ESTIMATOR_NAMES },
  },
} as const;

export const goalSchema = { type: 'object', required: ['kcal'], properties: { kcal: integerOrNull } } as const;

export const goalChangeSchema = {
  type: 'object',
  required: ['kcal', 'from'],
  additionalProperties: false,
  properties: { kcal: { anyOf: [{ type: 'integer', minimum: MIN_GOAL_KCAL, maximum: MAX_GOAL_KCAL }, { type: 'null' }] }, from: daySchema },
} as const;
