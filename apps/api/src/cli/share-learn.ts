/**
 * Chooses whose cards visitors may go through without logging in (ADR 0011),
 * or shows nobody's:
 *
 *   docker compose exec api node apps/api/src/cli/share-learn.js you@example.com
 *   docker compose exec api node apps/api/src/cli/share-learn.js --nobody
 *
 * Visitors only read: the cards, their labels and clips. Recordings, the word
 * list and reviews stay behind the login. The API must have started once, so
 * the migrations have created the column.
 */
import postgres from 'postgres';

async function main(): Promise<void> {
  const [arg] = process.argv.slice(2);
  if (!arg || (arg !== '--nobody' && !arg.includes('@'))) {
    console.error('Usage: share-learn <email> | --nobody');
    process.exit(1);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');

  const sql = postgres(url);
  try {
    // One transaction: the unique index allows one shared account at a time
    const shared = await sql.begin(async tx => {
      await tx`UPDATE users SET learn_public = false WHERE learn_public`;
      if (arg === '--nobody') return null;
      const [user] = await tx<{ email: string }[]>`
        UPDATE users SET learn_public = true WHERE email = ${arg.trim().toLowerCase()} RETURNING email
      `;
      if (!user) throw new Error(`There is no account ${arg}`);
      return user.email;
    });
    console.log(shared ? `Visitors now see the cards of ${shared}` : 'Visitors see no cards now');
  } finally {
    await sql.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
