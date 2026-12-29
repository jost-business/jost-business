/**
 * Fills the food table of the Meals app from the Swiss Food Composition
 * Database, English edition. Needed once, and again for a new version;
 * confirmed meals keep the values they had.
 *
 *   docker compose exec api node apps/api/src/cli/import-foods.js
 *
 * Another version by its address: ... import-foods.js https://.../file.xlsx
 */
import './workspace-libs';
import postgres from 'postgres';
import { FOOD_TABLE_URL, parseFoodTable, storeFoods } from '../app/meals/food-table';

async function main(): Promise<void> {
  const [address = FOOD_TABLE_URL, ...rest] = process.argv.slice(2);
  if (!address.startsWith('https://') || rest.length > 0) {
    console.error('Usage: import-foods [https address of the .xlsx file]');
    process.exit(1);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');

  const response = await fetch(address);
  if (!response.ok) throw new Error(`${address} answered ${response.status}`);
  const { source, foods } = parseFoodTable(Buffer.from(await response.arrayBuffer()));

  const sql = postgres(url);
  try {
    await storeFoods(sql, source, foods);
    console.log(`Imported ${foods.length} foods: ${source}`);
  } finally {
    await sql.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
