import { FoodMatcher } from './food-match';

/** Made up in the style of the food table, odd spellings included; the calories are rough. */
const FOODS: [name: string, category: string, kcal: number, synonyms?: string][] = [
  ['Rice polished, cooked in salted water', 'Cereal products, pulses and potatoes/Rice', 117],
  ['Rice polished, raw', 'Cereal products, pulses and potatoes/Rice', 350],
  ['Rice pudding, prepared (with full fat milk)', 'Sweets/Desserts', 120],
  ['Potatoe, peeled, steamed (without addition of salt)', 'Cereal products, pulses and potatoes/Potatoes', 77],
  ['Potato, peeled, raw', 'Cereal products, pulses and potatoes/Potatoes', 76],
  ['Potato chips', 'Savoury snacks', 530],
  ['Chicken, brest (schnitzel, ground), pan fried (without addition of fat and salt)', 'Meat and offal/Poultry', 145],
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
  ['Apple, fresh', 'Fruit/Fresh fruit', 50],
  ['Onion, raw', 'Vegetables/Fresh vegetables', 40],
  ['Radicchio red, raw', 'Vegetables/Fresh vegetables', 20],
  ['Celery, raw', 'Vegetables/Fresh vegetables', 18],
  ['Tuna salad on oil-vinagre-dressing (made from tuna in water)', 'Fish/Dishes', 110],
  ['Poultry with skin (average), raw', 'Meat and offal/Poultry', 160],
  ['Chicken, leg with skin, roasted', 'Meat and offal/Poultry', 185],
  ['Rice drink, plain', 'Non-alcoholic beverages/Drinks', 55],
  ['Bean, green, steamed', 'Vegetables/Cooked', 30],
  ['Tomato, raw', 'Vegetables/Fresh vegetables', 20],
  ['Cherry, raw', 'Fruit/Fresh fruit', 60],
  ['Chia seed', 'Nuts and seeds', 480],
  ['Pudding, vanilla', 'Sweets/Desserts', 100],
  ['Cheese grated', 'Milk and dairy products/Cheese', 400],
  ['Milk chocolate with almond', 'Sweets/Chocolate', 530],
  ['Almond drink, plain', 'Non-alcoholic beverages/Drinks', 30],
  ['Soya drink, plain', 'Non-alcoholic beverages/Drinks', 40],
  ['Soy drink, chocolate', 'Non-alcoholic beverages/Drinks', 76],
  ['Green pea, raw', 'Vegetables/Fresh vegetables', 90],
  ['Leafy salad (average), raw', 'Vegetables/Fresh vegetables', 17],
  ['Rosti (shredded potatoes), unprepared', 'Cereal products, pulses and potatoes/Potatoes', 108],
  ['Coconut', 'Fruit/Fresh fruit', 380],
  ['Coconut, dried (coco flakes)', 'Fruit/Dried fruit', 650],
  ['Porridge, prepared (with full fat milk)', 'Cereal products, pulses and potatoes/Cereals', 150],
  ['Oat flakes', 'Cereal products, pulses and potatoes/Cereals', 380],
  ['Turkey, brest, pan fried', 'Meat and offal/Poultry', 140],
  ['Sunflower oil', 'Fats and oils', 900],
  ['Sunflower seeds', 'Nuts and seeds', 600],
  ['Tomato soup', 'Dishes/Soups', 40],
  ['Lentil, cooked', 'Cereal products, pulses and potatoes/Pulses', 130],
];
const matcher = new FoodMatcher(FOODS.map(([name, category, kcal, synonyms = ''], id) => ({ id, name, category, kcal, synonyms })));
const nameOf = (id: number | null) => (id === null ? null : FOODS[id][0]);
const match = (text: string) => nameOf(matcher.match(text).foodId);

describe('FoodMatcher', () => {
  it.each([
    ['rice, cooked', 'Rice polished, cooked in salted water'],
    ['Potatoes, boiled', 'Potatoe, peeled, steamed (without addition of salt)'],
    ['chicken breast, grilled', 'Chicken, brest (schnitzel, ground), pan fried (without addition of fat and salt)'],
    ['boiled egg', 'Chicken egg, whole, hard boiled'],
    ['spaghetti, cooked', 'Pasta with egg, cooked in salted water'],
    ['feta cheese', 'Feta, cow milk'],
    ['olive oil', 'Olive oil'],
    ['strawberries', 'Strawberry, fresh'],
    ['aubergine', 'Eggplant, steamed'],
    // Words of a real answer: how it was peeled or ground does not make it another food
    ['kiwi fruit, raw, peeled', 'Kiwi fruit, raw'],
    ['icing sugar', 'Sugar, white'],
    // Skin and colour say nothing about an apple, whatever else in the table has them
    ['apple, raw, with skin', 'Apple, fresh'],
    ['apple, red, raw', 'Apple, fresh'],
    ['red onion, raw, sliced', 'Onion, raw'],
    ['chicken leg, roasted, with skin', 'Chicken, leg with skin, roasted'],
    ['chicken breast, grilled, diced', 'Chicken, brest (schnitzel, ground), pan fried (without addition of fat and salt)'],
    ['tomatoes, cherry', 'Tomato, raw'],
    ['cheese, shredded', 'Cheese grated'],
    ['rice', 'Rice polished, cooked in salted water'],
    ['almond milk', 'Almond drink, plain'],
    ['soy milk', 'Soya drink, plain'],
    ['mixed greens', 'Leafy salad (average), raw'],
    ['coconut, shredded', 'Coconut, dried (coco flakes)'],
    ['oatmeal, cooked', 'Porridge, prepared (with full fat milk)'],
    ['oatmeal, raw', 'Oat flakes'],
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
    // A spice the table does not have is not the chicken that was ground too
    expect(matcher.match('cumin, ground')).toEqual({ foodId: null, alternativeIds: [] });
    expect(matcher.match('xyzzy')).toEqual({ foodId: null, alternativeIds: [] });
    expect(matcher.match('')).toEqual({ foodId: null, alternativeIds: [] });
  });

  it.each([
    // What is in it or on it does not make it that
    ['tuna salad with celery', 'Tuna salad on oil-vinagre-dressing (made from tuna in water)'],
    // The last word says what it is
    ['lentil soup', 'Tomato soup'],
    // Dry seeds are not on a plate
    ['chia pudding', 'Pudding, vanilla'],
    // The table only has it out of the packet
    ['hash browns', 'Rosti (shredded potatoes), unprepared'],
    // Skin is fat on poultry, unlike on an apple
    ['turkey, roasted, with skin', 'Turkey, brest, pan fried'],
    // Breaded has far more calories, red beans are not green ones
    ['chicken breast, breaded, baked', 'Chicken, brest (schnitzel, ground), pan fried (without addition of fat and salt)'],
    ['red beans', 'Bean, green, steamed'],
  ])('asks about %s, and offers %s first', (asked, first) => {
    const { foodId, alternativeIds } = matcher.match(asked);
    expect(foodId).toBeNull();
    expect(nameOf(alternativeIds[0])).toBe(first);
  });

  it('takes neither the oil nor the seeds when only the plant is named', () => {
    expect(matcher.match('sunflower').foodId).toBeNull();
    expect(matcher.match('greens').foodId).toBeNull();
  });

  it('finds foods while the last word is still being typed', () => {
    expect(matcher.search('chicken bre', 1).map(nameOf)).toEqual(['Chicken, brest (schnitzel, ground), pan fried (without addition of fat and salt)']);
    expect(matcher.search('oliv', 5).map(nameOf)[0]).toBe('Olive oil');
    expect(matcher.search('potato', 2)).toHaveLength(2);
  });
});
