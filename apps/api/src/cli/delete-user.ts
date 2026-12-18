/**
 * Deletes an account for good: its sessions, admin role, sets, learning
 * progress and review log go with it. Cards and recordings stay, they belong
 * to their set. The admin page only deactivates (ADR 0013); this is for when
 * an account must really go. Never the last active admin.
 *
 *   docker compose exec -it api node apps/api/src/cli/delete-user.js someone@example.com
 *
 * Asks to type the e-mail again before it deletes anything.
 */
import './workspace-libs';
import { createInterface } from 'node:readline/promises';
import postgres from 'postgres';
import { deleteAccount, LastAdminError, normalizeEmail } from '../app/accounts/accounts';

async function main(): Promise<void> {
  const [email, ...rest] = process.argv.slice(2);
  if (!email?.includes('@') || rest.length > 0) {
    console.error('Usage: delete-user <email>');
    process.exit(1);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');

  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const confirmed = await prompt.question(`This deletes ${email} with all its learning progress. Type the e-mail again to go on: `);
  prompt.close();
  if (normalizeEmail(confirmed) !== normalizeEmail(email)) throw new Error('Not the same e-mail: nothing was deleted');

  const sql = postgres(url);
  try {
    if (!(await deleteAccount(sql, email))) throw new Error(`There is no account ${email}`);
    console.log(`Deleted ${email}`);
  } catch (error) {
    if (error instanceof LastAdminError) throw new Error(`${email} is the last active admin: make someone else an admin first`, { cause: error });
    throw error;
  } finally {
    await sql.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
