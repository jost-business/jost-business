import type postgres from 'postgres';
import type { LearnLanguage } from '@jost/models';
import { deleteMealPhotosOf } from '../meals/meal-photos';

/** The site would have no admin left who can log in. */
export class LastAdminError extends Error {
  constructor() {
    super('The site needs at least one active admin');
  }
}

type Sql = postgres.Sql | postgres.TransactionSql;

/**
 * Locks the admins until the transaction ends, so two changes at once (two
 * admins deactivating each other) take turns instead of both passing the
 * check below. Call it first in every transaction that may take an admin away.
 */
export async function lockAdmins(tx: postgres.TransactionSql): Promise<void> {
  // Always in the same order, so two transactions never wait for each other in a circle
  await tx`SELECT user_id FROM user_roles WHERE role = 'admin' ORDER BY user_id FOR UPDATE`;
}

/** Throws when the change made in this transaction left no active admin. */
export async function assertAnActiveAdminRemains(tx: Sql): Promise<void> {
  const [{ admins }] = await tx<{ admins: number }[]>`
    SELECT count(*)::int AS admins FROM user_roles r JOIN users u ON u.id = r.user_id
    WHERE r.role = 'admin' AND u.disabled_at IS NULL
  `;
  if (admins === 0) throw new LastAdminError();
}

/**
 * Deactivates an account: it cannot log in, and its sessions end at once (the
 * session check refuses it too, so nothing waits for the delete). Everything
 * it had stays, for reactivating. Never the last active admin. Answers false
 * when there is no such account.
 */
export async function deactivateAccount(sql: postgres.Sql, userId: string, by: string | null): Promise<boolean> {
  return sql.begin(async tx => {
    await lockAdmins(tx);
    // Deactivated already: keeps when and by whom
    const [found] = await tx`
      UPDATE users SET disabled_at = coalesce(disabled_at, now()), disabled_by = CASE WHEN disabled_at IS NULL THEN ${by}::uuid ELSE disabled_by END
      WHERE id = ${userId} RETURNING id
    `;
    if (!found) return false;
    await assertAnActiveAdminRemains(tx);
    await tx`DELETE FROM sessions WHERE user_id = ${userId}`;
    return true;
  });
}

/**
 * Lets an account log in again, with its roles, sets and progress as they
 * were. Sessions from before are not revived: one may have been started
 * while the account was being deactivated (the password check passed just
 * before), and nobody should be logged in by that later.
 */
export async function reactivateAccount(sql: postgres.Sql, userId: string): Promise<boolean> {
  return sql.begin(async tx => {
    const found = await tx`UPDATE users SET disabled_at = NULL, disabled_by = NULL WHERE id = ${userId} RETURNING id`;
    await tx`DELETE FROM sessions WHERE user_id = ${userId}`;
    return found.length > 0;
  });
}

/** Another account has this e-mail already. */
export class EmailTakenError extends Error {
  constructor() {
    super('There is an account with this e-mail already');
  }
}

export interface NewAccount {
  email: string;
  name: string;
  passwordHash: string;
  admin: boolean;
  sets: readonly LearnLanguage[];
  /** Those of its sets it learns with Learn SRS (ADR 0017); the route checks they are some of `sets`. */
  srs: readonly LearnLanguage[];
  /** The sets it speaks: records their word wishes (ADR 0014). */
  speaks: readonly LearnLanguage[];
  /** Whether it has the Meals app. */
  meals: boolean;
}

/** Creates an account with its role, sets and the sets it speaks in one go; answers its id. */
export async function createAccount(sql: postgres.Sql, account: NewAccount, by: string): Promise<string> {
  try {
    return await sql.begin(async tx => {
      const [{ id }] = await tx<{ id: string }[]>`
        INSERT INTO users (email, name, password_hash)
        VALUES (${normalizeEmail(account.email)}, ${account.name.trim()}, ${account.passwordHash})
        RETURNING id
      `;
      if (account.admin) await tx`INSERT INTO user_roles (user_id, role, granted_by) VALUES (${id}, 'admin', ${by})`;
      await assignSets(tx, id, account.sets, by);
      await grantSrs(tx, id, account.srs);
      await assignSpeaks(tx, id, account.speaks, by);
      await grantMeals(tx, id, account.meals, by);
      return id;
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') throw new EmailTakenError();
    throw error;
  }
}

export interface AccountChanges {
  name: string;
  admin: boolean;
  sets: readonly LearnLanguage[];
  srs: readonly LearnLanguage[];
  speaks: readonly LearnLanguage[];
  meals: boolean;
}

/**
 * Gives an account this name, admin role, sets (with or without Learn SRS)
 * and sets it speaks, and the Meals app or not. Sets it keeps keep when
 * and by whom they were assigned; its progress in a set taken away and its
 * meals stay, for when it gets them back. Never takes the role from the last active
 * admin. Answers false when there is no such account.
 */
export async function changeAccount(sql: postgres.Sql, userId: string, changes: AccountChanges, by: string): Promise<boolean> {
  return sql.begin(async tx => {
    await lockAdmins(tx);
    const [found] = await tx`UPDATE users SET name = ${changes.name.trim()} WHERE id = ${userId} RETURNING id`;
    if (!found) return false;
    if (changes.admin) {
      await tx`INSERT INTO user_roles (user_id, role, granted_by) VALUES (${userId}, 'admin', ${by}) ON CONFLICT DO NOTHING`;
    } else {
      await tx`DELETE FROM user_roles WHERE user_id = ${userId} AND role = 'admin'`;
      await assertAnActiveAdminRemains(tx);
    }
    await tx`DELETE FROM learn_set_members WHERE user_id = ${userId} AND NOT (language = ANY(${tx.array([...changes.sets])}::text[]))`;
    await assignSets(tx, userId, changes.sets, by);
    await grantSrs(tx, userId, changes.srs);
    await tx`DELETE FROM learn_set_speakers WHERE user_id = ${userId} AND NOT (language = ANY(${tx.array([...changes.speaks])}::text[]))`;
    await assignSpeaks(tx, userId, changes.speaks, by);
    await grantMeals(tx, userId, changes.meals, by);
    return true;
  });
}

/** Sets a new password and ends every session of the account. Answers false when there is no such account. */
export async function setPassword(sql: postgres.Sql, userId: string, passwordHash: string): Promise<boolean> {
  return sql.begin(async tx => {
    const found = await tx`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${userId} RETURNING id`;
    await tx`DELETE FROM sessions WHERE user_id = ${userId}`;
    return found.length > 0;
  });
}

/** As the login compares it. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function assignSets(tx: postgres.TransactionSql, userId: string, sets: readonly LearnLanguage[], by: string): Promise<void> {
  if (sets.length === 0) return;
  await tx`
    INSERT INTO learn_set_members ${tx(sets.map(language => ({ user_id: userId, language, assigned_by: by })))}
    ON CONFLICT DO NOTHING
  `;
}

/** Learn SRS on for these of its sets and off for the others (ADR 0017). */
async function grantSrs(tx: postgres.TransactionSql, userId: string, srs: readonly LearnLanguage[]): Promise<void> {
  await tx`UPDATE learn_set_members SET srs = (language = ANY(${tx.array([...srs])}::text[])) WHERE user_id = ${userId}`;
}

async function assignSpeaks(tx: postgres.TransactionSql, userId: string, speaks: readonly LearnLanguage[], by: string): Promise<void> {
  if (speaks.length === 0) return;
  await tx`
    INSERT INTO learn_set_speakers ${tx(speaks.map(language => ({ user_id: userId, language, assigned_by: by })))}
    ON CONFLICT DO NOTHING
  `;
}

async function grantMeals(tx: postgres.TransactionSql, userId: string, meals: boolean, by: string): Promise<void> {
  if (meals) await tx`INSERT INTO meal_users (user_id, granted_by) VALUES (${userId}, ${by}) ON CONFLICT DO NOTHING`;
  else await tx`DELETE FROM meal_users WHERE user_id = ${userId}`;
}

/**
 * Deletes an account for good, with its sessions, role, sets, progress,
 * review log and meals; cards and recordings stay with their set. Never the last active
 * admin. Only the delete-user CLI calls it: the admin page deactivates.
 * Answers false when there is no account with this e-mail.
 */
export async function deleteAccount(sql: postgres.Sql, email: string): Promise<boolean> {
  const id = await sql.begin(async tx => {
    await lockAdmins(tx);
    const [deleted] = await tx<{ id: string }[]>`DELETE FROM users WHERE email = ${normalizeEmail(email)} RETURNING id`;
    if (deleted) await assertAnActiveAdminRemains(tx);
    return deleted?.id;
  });
  // Its meals went with it; their photos are files, deleted once that is certain
  if (id) await deleteMealPhotosOf(id);
  return id !== undefined;
}
