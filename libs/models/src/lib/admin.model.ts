import type { LearnLanguage } from './learn.model';

/** An account as the admin page lists it (GET /admin/accounts). */
export interface AdminAccountDto {
  id: string;
  email: string;
  name: string;
  /** Whether it is an admin of the site (ADR 0012); every account is a user. */
  admin: boolean;
  /** The language sets it learns (ADR 0013), in catalog order. */
  sets: LearnLanguage[];
  /** Those of its sets it learns with Learn SRS (ADR 0017), in catalog order. */
  srs: LearnLanguage[];
  /** The sets it speaks: it records their word wishes (ADR 0014). */
  speaks: LearnLanguage[];
  /** Whether it has the Meals app (docs/meals/spec.md). */
  meals: boolean;
  createdAt: string;
  /** Null until its first login since the field exists. */
  lastLoginAt: string | null;
  /** Set while it is deactivated: it cannot log in. */
  disabledAt: string | null;
}

/** POST /admin/accounts. The password follows PASSWORD_RULE. */
export interface AdminAccountCreate {
  email: string;
  name: string;
  password: string;
  admin: boolean;
  sets: LearnLanguage[];
  /** Some of `sets`. */
  srs: LearnLanguage[];
  speaks: LearnLanguage[];
  meals: boolean;
}

/** PUT /admin/accounts/:id: everything about an account but its password. */
export interface AdminAccountChanges {
  name: string;
  admin: boolean;
  sets: LearnLanguage[];
  /** Some of `sets`. */
  srs: LearnLanguage[];
  speaks: LearnLanguage[];
  meals: boolean;
}

/** PUT /admin/accounts/:id/password. Ends the account's sessions. */
export interface AdminPasswordChange {
  password: string;
}

/** A word a learner keeps forgetting: most lapses first. */
export interface HardWordDto {
  cardId: string;
  front: string;
  back: string;
  lapses: number;
}

/** How a learner is doing in one set (GET /admin/accounts/:id/progress). */
export interface SetProgressDto {
  language: LearnLanguage;
  /** Cards of the set; those without a rating yet count as new. */
  cards: number;
  new: number;
  /** Being learned or relearned: due again within minutes or hours. */
  learning: number;
  /** In review: the schedule spaces them out. */
  learned: number;
  /** Rated before and due by the end of today. */
  dueToday: number;
  reviewsLast7Days: number;
  hardWords: HardWordDto[];
  lastReviewAt: string | null;
  /** Days in a row with a review, up to today (or yesterday, while today may still come). */
  streakDays: number;
  /** Ratings less than 5 minutes apart form one session; their spans summed. */
  timeSpentMs: number;
}

export interface LearnerProgressDto {
  accountId: string;
  lastLoginAt: string | null;
  sets: SetProgressDto[];
}
