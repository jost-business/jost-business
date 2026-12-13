import type postgres from 'postgres';
import type { UserDto } from '@jost/models';
import { DUMMY_HASH, verifyPassword } from './password';

/**
 * The user with this e-mail and password, or null. Unknown e-mail and wrong
 * password take the same time and give the same answer, so a login does not
 * reveal which accounts exist.
 */
export async function findUserByPassword(sql: postgres.Sql, email: string, password: string): Promise<UserDto | null> {
  const [user] = await sql<(UserDto & { passwordHash: string })[]>`
    SELECT id, email, name, password_hash AS "passwordHash" FROM users WHERE email = ${email.trim().toLowerCase()}
  `;
  const valid = await verifyPassword(password, user?.passwordHash ?? (await DUMMY_HASH));
  return user && valid ? { id: user.id, email: user.email, name: user.name } : null;
}
