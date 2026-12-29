import type postgres from 'postgres';
import type { NutrientKey, NutrientValues } from '@jost/models';
import { readSheet, type SheetRow } from './xlsx';

/**
 * The Swiss Food Composition Database V7.1 in English (Federal Food Safety
 * and Veterinary Office). Apps may use it when they name the source, but
 * passing the data on is not clearly allowed: the server downloads it
 * itself (import-foods CLI), it never goes into this public repo.
 */
export const FOOD_TABLE_URL = 'https://naehrwertdaten.ch/wp-content/uploads/2026/07/Swiss_food_composition_database.xlsx';

export interface FoodRow {
  id: number;
  name: string;
  synonyms: string;
  category: string;
  nutrients: NutrientValues;
}

/**
 * The columns by their titles, units included: should a later version move a
 * column or change its unit, the import stops instead of storing wrong numbers.
 */
const COLUMNS: Record<NutrientKey, string> = {
  kcal: 'Energy, kilocalories (kcal)',
  sugar: 'Sugars (g)',
  carbs: 'Carbohydrates, available (g)',
  protein: 'Protein (g)',
  fat: 'Fat, total (g)',
  fibre: 'Dietary fibres (g)',
  starch: 'Starch (g)',
  saturatedFat: 'Fatty acids, saturated (g)',
  monounsaturatedFat: 'Fatty acids, monounsaturated (g)',
  polyunsaturatedFat: 'Fatty acids, polyunsaturated (g)',
  linoleicAcid: 'Linoleic acid (g)',
  alphaLinolenicAcid: 'Alpha-linolenic acid (g)',
  epa: 'Eicosapentaenoic acid EPA (g)',
  dha: 'Docosahexaenoic acid (DHA) (g)',
  cholesterol: 'Cholesterol (mg)',
  salt: 'Salt (NaCl) (g)',
  alcohol: 'Alcohol (g)',
  water: 'Water (g)',
  vitaminA: 'Vitamin A activity, RE (µg)',
  vitaminARae: 'Vitamin A activity, RAE (µg)',
  retinol: 'Retinol (µg)',
  betaCaroteneActivity: 'Beta-carotene activity (µg)',
  betaCarotene: 'Beta-carotene (µg)',
  vitaminB1: 'Vitamin B1 (thiamine) (mg)',
  vitaminB2: 'Vitamin B2 (riboflavin) (mg)',
  vitaminB6: 'Vitamin B6 (pyridoxine) (mg)',
  vitaminB12: 'Vitamin B12 (cobalamin) (µg)',
  niacinEquivalent: 'Niacin equivalent (mg)',
  niacin: 'Niacin (mg)',
  folate: 'Folate (µg)',
  pantothenicAcid: 'Pantothenic acid (mg)',
  vitaminC: 'Vitamin C (ascorbic acid) (mg)',
  vitaminD: 'Vitamin D (calciferol) (µg)',
  vitaminE: 'Vitamin E (α-tocopherol) (mg)',
  potassium: 'Potassium (K) (mg)',
  sodium: 'Sodium (Na) (mg)',
  chloride: 'Chloride (Cl) (mg)',
  calcium: 'Calcium (Ca) (mg)',
  magnesium: 'Magnesium (Mg) (mg)',
  phosphorus: 'Phosphorus (P) (mg)',
  iron: 'Iron (Fe) (mg)',
  iodide: 'Iodide (I) (µg)',
  zinc: 'Zinc (Zn) (mg)',
  selenium: 'Selenium (Se) (µg)',
};

// The file writes µ as either of two characters and breaks "Beta- carotene" in the title
const title = (text: string) =>
  text
    .replace(/\u03bc/g, '\u00b5')
    .replace(/\s+/g, ' ')
    .replace('- ', '-')
    .trim();

/** The foods of the downloaded file and what the file calls itself, with its version. */
export function parseFoodTable(file: Buffer): { source: string; foods: FoodRow[] } {
  const rows = readSheet(file, 1);
  const headerAt = rows.findIndex(row => row['A'] === 'ID');
  if (headerAt < 1) throw new Error('Not the expected food table: no header row');
  const header = rows[headerAt];

  const columnOf = (wanted: string): string => {
    const column = Object.keys(header).find(key => title(header[key]) === wanted);
    if (!column) throw new Error(`The food table has no column "${wanted}"`);
    return column;
  };
  const name = columnOf('Name');
  const synonyms = columnOf('Synonyms');
  const category = columnOf('Category');
  const unit = columnOf('Matrix unit');
  const columns = (Object.keys(COLUMNS) as NutrientKey[]).map(key => [key, columnOf(COLUMNS[key])] as const);

  const foods = rows
    .slice(headerAt + 1)
    // Rows without a value are notes or empty
    .filter(row => row['A'] && row[name] && row[unit])
    .map((row): FoodRow => {
      const id = Number(row['A']);
      if (!Number.isInteger(id)) throw new Error(`"${row['A']}" is not the id of a food`);
      if (row[unit] !== 'per 100g edible portion') throw new Error(`${row[name]}: values ${row[unit]}, not per 100 g`);
      return { id, name: row[name], synonyms: row[synonyms] ?? '', category: row[category] ?? '', nutrients: nutrientsOf(row, columns) };
    });
  return { source: rows[0]['A'] ?? 'Swiss food composition database', foods };
}

function nutrientsOf(row: SheetRow, columns: (readonly [NutrientKey, string])[]): NutrientValues {
  const values: NutrientValues = {};
  for (const [key, column] of columns) {
    const value = amount(row[column], row);
    if (value !== undefined) values[key] = value;
  }
  return values;
}

/**
 * "n.d." and an empty cell mean nobody knows: undefined, never 0. Traces
 * ("tr.") and less than could be measured ("<0.5") are as good as nothing.
 */
function amount(cell: string | undefined, row: SheetRow): number | undefined {
  if (cell === undefined || cell === 'n.d.') return undefined;
  if (cell === 'tr.' || /^<\s*\d+(\.\d+)?$/.test(cell)) return 0;
  const value = Number(cell);
  if (!Number.isFinite(value) || value < 0) throw new Error(`"${cell}" of food ${row['A']} is no amount`);
  return value;
}

/** Puts this version of the table in place; foods it no longer has are kept for old meals but not offered. */
export async function storeFoods(sql: postgres.Sql, source: string, foods: readonly FoodRow[]): Promise<void> {
  if (foods.length === 0) throw new Error('The food table is empty: nothing was changed');
  await sql.begin(async tx => {
    await tx`UPDATE foods SET current = false`;
    // In parts: Postgres takes at most 65,534 parameters in one statement
    for (let start = 0; start < foods.length; start += 500) {
      const rows = foods.slice(start, start + 500).map(food => ({ ...food, nutrients: tx.json(food.nutrients), source }));
      await tx`
        INSERT INTO foods ${tx(rows, 'id', 'name', 'synonyms', 'category', 'nutrients', 'source')}
        ON CONFLICT (id) DO UPDATE SET
          name = excluded.name, synonyms = excluded.synonyms, category = excluded.category,
          nutrients = excluded.nutrients, source = excluded.source, current = true
      `;
    }
  });
}
