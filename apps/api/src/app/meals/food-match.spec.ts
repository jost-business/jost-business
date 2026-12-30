import { FoodMatcher } from './food-match';

/** Made up in the style of the food table, odd spellings included; the calories are rough. */
const FOODS: [name: string, category: string, kcal: number, synonyms?: string][] = [
  ['Rice polished, cooked in salted water', 'Cereal products, pulses and potatoes/Rice', 117],
  ['Rice polished, raw', 'Cereal products, pulses and potatoes/Rice', 350],
  ['Rice pudding, prepared (with full fat milk)', 'Sweets/Desserts', 120],
  ['Potatoe, peeled, steamed (without addition of salt)', 'Cereal products, pulses and potatoes/Potatoes', 77],
  ['Potato, peeled, raw', 'Cereal products, pulses and potatoes/Potatoes', 76],
  ['Potato chips', 'Savoury snacks', 530],
  ['Chicken, brest, pan fried (without addition of fat and salt)', 'Meat and offal/Poultry', 145],
  ['Chicken, breast, without skin, raw', 'Meat and offal/Poultry', 105],
  ['Chicken egg, whole, hard boiled', 'Eggs', 144],
  ['Pasta with egg, cooked in salted water', 'Cereal products, pulses and potatoes/Pasta', 160],
  ['Butterhead lettuce, raw', 'Vegetables/Fresh', 14],
  ['Iceberg lettuce, raw', 'Vegetables/Fresh', 13],
  ['Blue cheese (average)', 'Milk and dairy products/Cheese', 350],
  ['Cottage cheese', 'Milk and dairy products/Cheese', 100],
  ['Feta, cow milk', 'Milk and dairy products/Cheese', 270],
  ['Olive oil', 'Fats and oils', 900],
  ['Pizza dough (with olive oil), baked', 'Bread', 290],
  ['Coffee, black, no sugar added', 'Non-alcoholic beverages/Coffee', 2],
  ['Coffee, instant, powder', 'Non-alcoholic beverages/Coffee', 350],
  ['Strawberry, fresh', 'Fruit/Fresh', 39],
  ['Kiwi fruit, raw', 'Fruit/Fresh fruit', 60],
  ['Sugar, white', 'Sweets/Sugar and sweeteners', 400],
  ['Sugar pea, raw', 'Vegetables/Fresh vegetables', 40],
  ['Eggplant, steamed', 'Vegetables/Cooked', 25, 'Aubergine'],
];
const matcher = new FoodMatcher(FOODS.map(([name, category, kcal, synonyms = ''], id) => ({ id, name, category, kcal, synonyms })));
const nameOf = (id: number | null) => (id === null ? null : FOODS[id][0]);
const match = (text: string) => nameOf(matcher.match(text).foodId);

describe('FoodMatcher', () => {
  it.each([
    ['rice, cooked', 'Rice polished, cooked in salted water'],
    ['Potatoes, boiled', 'Potatoe, peeled, steamed (without addition of salt)'],
    ['chicken breast, grilled', 'Chicken, brest, pan fried (without addition of fat and salt)'],
    ['boiled egg', 'Chicken egg, whole, hard boiled'],
    ['spaghetti, cooked', 'Pasta with egg, cooked in salted water'],
    ['feta cheese', 'Feta, cow milk'],
    ['olive oil', 'Olive oil'],
    ['strawberries', 'Strawberry, fresh'],
    ['aubergine', 'Eggplant, steamed'],
    // Words of a real answer: how it was peeled or ground does not make it another food
    ['kiwi fruit, raw, peeled', 'Kiwi fruit, raw'],
    ['icing sugar', 'Sugar, white'],
  ])('%s is %s', (asked, expected) => {
    expect(match(asked)).toBe(expected);
  });

  it('takes the cooked food when nobody said raw, where a plate cannot hold the raw one', () => {
    expect(match('white rice')).toBe('Rice polished, cooked in salted water');
    expect(match('rice polished, raw')).toBe('Rice polished, raw');
  });

  it('never takes a dried food unasked: it has many times the calories', () => {
    expect(match('coffee')).toBe('Coffee, black, no sugar added');
    expect(match('instant coffee powder')).toBe('Coffee, instant, powder');
  });

  it('asks when the candidates differ in calories, and just takes one when they do not', () => {
    const cheese = matcher.match('cheese');
    expect(cheese.foodId).toBeNull();
    expect(cheese.alternativeIds.map(nameOf)).toEqual(expect.arrayContaining(['Blue cheese (average)', 'Cottage cheese']));
    expect(match('lettuce')).toMatch(/lettuce/);
  });

  it('asks when only a part of the words is known, and offers what is close', () => {
    const { foodId, alternativeIds } = matcher.match('cauliflower rice');
    expect(foodId).toBeNull();
    expect(alternativeIds.map(nameOf)).toContain('Rice polished, cooked in salted water');
    expect(matcher.match('xyzzy')).toEqual({ foodId: null, alternativeIds: [] });
    expect(matcher.match('')).toEqual({ foodId: null, alternativeIds: [] });
  });

  it('finds foods while the last word is still being typed', () => {
    expect(matcher.search('chicken bre', 1).map(nameOf)).toEqual(['Chicken, brest, pan fried (without addition of fat and salt)']);
    expect(matcher.search('oliv', 5).map(nameOf)[0]).toBe('Olive oil');
    expect(matcher.search('potato', 2)).toHaveLength(2);
  });
});
