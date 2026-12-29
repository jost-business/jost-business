import { LEARN_LANGUAGE_CODES } from '@jost/models';

const dateTime = { type: 'string', format: 'date-time' } as const;
const dateTimeOrNull = { type: ['string', 'null'], format: 'date-time' } as const;

export const accountIdParams = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } } as const;

export const nameSchema = { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' } as const;
export const emailSchema = { type: 'string', minLength: 3, maxLength: 254, pattern: '^[^\\s@]+@[^\\s@]+$' } as const;
/** The rule itself (PASSWORD_RULE) is checked in the handler, with its message. */
export const passwordSchema = { type: 'string', minLength: 1, maxLength: 256 } as const;
export const setsSchema = {
  type: 'array',
  uniqueItems: true,
  maxItems: LEARN_LANGUAGE_CODES.length,
  items: { type: 'string', enum: LEARN_LANGUAGE_CODES },
} as const;

export const accountSchema = {
  type: 'object',
  required: ['id', 'email', 'name', 'admin', 'sets', 'srs', 'speaks', 'meals', 'createdAt', 'lastLoginAt', 'disabledAt'],
  properties: {
    id: { type: 'string' },
    email: { type: 'string' },
    name: { type: 'string' },
    admin: { type: 'boolean' },
    sets: { type: 'array', items: { type: 'string' } },
    srs: { type: 'array', items: { type: 'string' } },
    speaks: { type: 'array', items: { type: 'string' } },
    meals: { type: 'boolean' },
    createdAt: dateTime,
    lastLoginAt: dateTimeOrNull,
    disabledAt: dateTimeOrNull,
  },
} as const;

export const accountCreateSchema = {
  type: 'object',
  required: ['email', 'name', 'password', 'admin', 'sets', 'srs', 'speaks', 'meals'],
  additionalProperties: false,
  properties: {
    email: emailSchema,
    name: nameSchema,
    password: passwordSchema,
    admin: { type: 'boolean' },
    sets: setsSchema,
    srs: setsSchema,
    speaks: setsSchema,
    meals: { type: 'boolean' },
  },
} as const;

export const accountChangesSchema = {
  type: 'object',
  required: ['name', 'admin', 'sets', 'srs', 'speaks', 'meals'],
  additionalProperties: false,
  properties: { name: nameSchema, admin: { type: 'boolean' }, sets: setsSchema, srs: setsSchema, speaks: setsSchema, meals: { type: 'boolean' } },
} as const;

export const passwordChangeSchema = {
  type: 'object',
  required: ['password'],
  additionalProperties: false,
  properties: { password: passwordSchema },
} as const;

const hardWordSchema = {
  type: 'object',
  required: ['cardId', 'front', 'back', 'lapses'],
  properties: { cardId: { type: 'string' }, front: { type: 'string' }, back: { type: 'string' }, lapses: { type: 'integer' } },
} as const;

const count = { type: 'integer' } as const;

export const progressSchema = {
  type: 'object',
  required: ['accountId', 'lastLoginAt', 'sets'],
  properties: {
    accountId: { type: 'string' },
    lastLoginAt: dateTimeOrNull,
    sets: {
      type: 'array',
      items: {
        type: 'object',
        required: ['language', 'cards', 'new', 'learning', 'learned', 'dueToday', 'reviewsLast7Days', 'hardWords', 'lastReviewAt', 'streakDays', 'timeSpentMs'],
        properties: {
          language: { type: 'string' },
          cards: count,
          new: count,
          learning: count,
          learned: count,
          dueToday: count,
          reviewsLast7Days: count,
          hardWords: { type: 'array', items: hardWordSchema },
          lastReviewAt: dateTimeOrNull,
          streakDays: count,
          timeSpentMs: count,
        },
      },
    },
  },
} as const;
