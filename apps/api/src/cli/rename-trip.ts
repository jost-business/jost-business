/**
 * Gives a trip a new id: the row, its photo labels (they follow through the
 * foreign key) and its photo folder. The id is in the gallery's URL, so old
 * links to the trip stop working.
 *
 *   docker compose exec api node apps/api/src/cli/rename-trip.js 2025-03-dakla 2025-03-dakhla
 *
 * The folder moves inside the database transaction: if moving it fails, the
 * database keeps the old id too, so the two never disagree.
 */
import { existsSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import postgres from 'postgres';
import { PHOTOS_DIR } from '../app/photos/photos';

/** The same rule as the API's idSchema. */
const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function main(): Promise<void> {
  const [from, to] = process.argv.slice(2);
  if (!from || !to || from === to) {
    console.error('Usage: rename-trip <current id> <new id>');
    process.exit(1);
  }
  if (!ID_PATTERN.test(to) || to.length < 3 || to.length > 64) {
    throw new Error(`${to} is not a valid id: lower-case words separated by dashes, 3 to 64 characters`);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');

  const sql = postgres(url);
  try {
    await sql.begin(async tx => {
      const [trip] = await tx`SELECT id FROM trips WHERE id = ${from} FOR UPDATE`;
      if (!trip) throw new Error(`There is no trip ${from}`);
      const [taken] = await tx`SELECT id FROM trips WHERE id = ${to}`;
      if (taken) throw new Error(`There is already a trip ${to}`);

      await tx`UPDATE trips SET id = ${to} WHERE id = ${from}`;

      const oldDir = join(PHOTOS_DIR, from);
      const newDir = join(PHOTOS_DIR, to);
      if (existsSync(newDir)) throw new Error(`The folder ${newDir} already exists`);
      // A trip without photos may have no folder yet
      if (existsSync(oldDir)) await rename(oldDir, newDir);
    });
    console.log(`${from} is now ${to}`);
  } finally {
    await sql.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
