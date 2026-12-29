import { NUTRIENTS } from '@jost/models';
import { xlsxFile } from '../../test/xlsx-file';
import { parseFoodTable } from './food-table';

/** Titles as the official file writes them, with its odd spellings. */
const TITLES = [
  'Energy, kilojoules (kJ)',
  'Energy, kilocalories (kcal)',
  'Fat, total (g)',
  'Fatty acids, saturated (g)',
  'Fatty acids, monounsaturated (g)',
  'Fatty acids, polyunsaturated (g)',
  'Linoleic acid (g)',
  'Alpha-linolenic acid (g)',
  'Eicosapentaenoic acid EPA (g)',
  'Docosahexaenoic acid (DHA) (g)',
  'Cholesterol (mg)',
  'Carbohydrates, available (g)',
  'Sugars (g)',
  'Starch (g)',
  'Dietary fibres (g)',
  'Protein (g)',
  'Salt (NaCl) (g)',
  'Alcohol (g)',
  'Water (g)',
  'Vitamin A activity, RE (\u00b5g)',
  'Vitamin A activity, RAE (\u03bcg)',
  'Retinol (\u00b5g)',
  'Beta- carotene activity (\u00b5g)',
  'Beta-carotene (\u00b5g)',
  'Vitamin B1 (thiamine) (mg)',
  'Vitamin B2 (riboflavin) (mg)',
  'Vitamin B6 (pyridoxine) (mg)',
  'Vitamin B12 (cobalamin) (\u00b5g)',
  'Niacin equivalent (mg)',
  'Niacin (mg)',
  'Folate (\u00b5g)',
  'Pantothenic acid (mg)',
  'Vitamin C (ascorbic acid) (mg)',
  'Vitamin D (calciferol) (\u00b5g)',
  'Vitamin E (\u03b1-tocopherol) (mg)',
  'Potassium (K) (mg)',
  'Sodium (Na) (mg)',
  'Chloride (Cl) (mg)',
  'Calcium (Ca) (mg)',
  'Magnesium (Mg) (mg)',
  'Phosphorus (P) (mg)',
  'Iron (Fe) (mg)',
  'Iodide (I) (\u00b5g)',
  'Zinc (Zn) (mg)',
  'Selenium (Se) (\u00b5g)',
];

/** A, B, ..., Z, AA, ... */
const column = (index: number): string => (index < 26 ? '' : column(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));
const columnOf = (title: string) => column(5 + TITLES.indexOf(title));

function table(foods: Record<string, string | number>[], titles = TITLES): Buffer {
  const header = {
    A: 'ID',
    B: 'Name',
    C: 'Synonyms',
    D: 'Category',
    E: 'Matrix unit',
    ...Object.fromEntries(titles.map((title, i) => [column(5 + i), title])),
  };
  return xlsxFile([{ A: 'Swiss food composition database V 7.1' }, {}, header, ...foods]);
}

const RICE = { A: 1066, B: 'Rice polished, cooked', D: 'Cereals/Rice', E: 'per 100g edible portion' };

describe('the food table', () => {
  it('reads name, synonyms, category and every value, and names its source', () => {
    const amounts = Object.fromEntries(TITLES.map((title, index) => [columnOf(title), index + 0.5]));
    const { source, foods } = parseFoodTable(table([{ ...RICE, C: 'White rice <long & short>', ...amounts }]));

    expect(source).toBe('Swiss food composition database V 7.1');
    expect(foods).toHaveLength(1);
    expect(foods[0]).toMatchObject({ id: 1066, name: 'Rice polished, cooked', synonyms: 'White rice <long & short>', category: 'Cereals/Rice' });
    expect(Object.keys(foods[0].nutrients).sort()).toEqual(NUTRIENTS.map(({ key }) => key).sort());
    expect(foods[0].nutrients).toMatchObject({ kcal: 1.5, fat: 2.5, sugar: 12.5, selenium: 44.5 });
  });

  it('leaves out what nobody knows, and counts traces as nothing', () => {
    const { foods } = parseFoodTable(
      table([
        { ...RICE, [columnOf('Sugars (g)')]: 'n.d.', [columnOf('Fat, total (g)')]: 'tr.', [columnOf('Iron (Fe) (mg)')]: '<0.1', [columnOf('Protein (g)')]: 0 },
      ]),
    );
    expect(foods[0].nutrients).toEqual({ fat: 0, iron: 0, protein: 0 });
  });

  it('stops at anything it does not understand instead of storing a wrong number', () => {
    expect(() => parseFoodTable(table([{ ...RICE, [columnOf('Sugars (g)')]: 'about 3' }]))).toThrow('"about 3" of food 1066 is no amount');
    expect(() => parseFoodTable(table([{ ...RICE, E: 'per 100ml' }]))).toThrow('not per 100 g');
    // Sugar in another unit
    expect(() =>
      parseFoodTable(
        table(
          [RICE],
          TITLES.map(title => title.replace('Sugars (g)', 'Sugars (mg)')),
        ),
      ),
    ).toThrow('no column "Sugars (g)"');
    expect(() => parseFoodTable(Buffer.from('<html>moved</html>'))).toThrow('Not a zip file');
  });
});
