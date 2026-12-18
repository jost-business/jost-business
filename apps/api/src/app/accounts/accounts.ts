import type postgres from 'postgres';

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
