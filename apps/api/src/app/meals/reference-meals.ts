import type { ReferenceMeal } from './evaluation';

const PHOTOS = 'https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset/imagery/realsense_overhead';

const meal = (id: string, kcal: number, grams: number, foods: string): ReferenceMeal => ({ id, photo: `${PHOTOS}/dish_${id}/rgb.png`, kcal, grams, foods });

/**
 * Twenty meals of a canteen, weighed food by food, from Nutrition5k by
 * Google Research (CC BY 4.0, https://github.com/google-research-datasets/Nutrition5k).
 * Foods under 5 g are left out of the text, not of the sums.
 *
 * The first ten are those of the test in ADR 0021; the others were taken at
 * even steps through the dataset (2 to 6 foods of 5 g or more, 150 to 1000 kcal), so that
 * nobody chose what suits a model. Change them and old results no longer compare.
 */
export const REFERENCE_MEALS: readonly ReferenceMeal[] = [
  meal('1557862783', 443, 258, 'cauliflower 77 g, steak 118 g, chicken 63 g'),
  meal('1557937157', 355, 271, 'strawberries 36 g, broccoli 63 g, raspberries 49 g, eggs 96 g, bacon 27 g'),
  meal('1558635618', 220, 334, 'corn on the cob 74 g, apple 117 g, white rice 43 g, cauliflower 100 g'),
  meal('1558722207', 83, 160, 'apple 160 g'),
  meal('1559849497', 521, 340, 'almonds 61 g, pears 201 g, grapes 78 g'),
  meal('1561739265', 292, 308, 'sweet potato 82 g, hash browns 43 g, broccoli 51 g, egg whites 71 g, berries 61 g'),
  meal('1565035830', 340, 414, 'cherry tomatoes 65 g, chicken breast 164 g, bell peppers 36 g, cauliflower 110 g, onions 39 g'),
  meal('1565811025', 361, 277, 'spinach (raw) 20 g, chicken 205 g, broccoli 52 g'),
  meal('1566328805', 928, 488, 'cherry tomatoes 36 g, pizza 233 g, chicken 167 g, pineapple 52 g'),
  meal('1568401233', 490, 418, 'squash 113 g, carrot 75 g, tuna salad 228 g'),
  meal('1564675118', 177, 238, 'watermelon 77 g, sweet potato 157 g'),
  meal('1563220987', 225, 110, 'pork 84 g, zucchini 6 g, white rice 11 g'),
  meal('1560541760', 466, 372, 'chard 9 g, white rice 19 g, olive oil 8 g, arugula 52 g, cauliflower 63 g, chicken 192 g'),
  meal('1562173175', 165, 163, 'milk 75 g, chia seeds 18 g, greek yogurt 70 g'),
  meal('1563216659', 190, 173, 'chicken breast 90 g, wheat berry 9 g, squash 63 g'),
  meal('1566923004', 159, 153, 'scrambled eggs 84 g, pineapple 69 g'),
  meal('1562774346', 423, 264, 'cheese 13 g, scrambled eggs 251 g'),
  meal('1561749778', 335, 340, 'broccoli 87 g, salmon 122 g, cherry tomatoes 66 g, pepper 6 g, brown rice 24 g, radishes 25 g'),
  meal('1565811423', 240, 290, 'wheat berry 89 g, salmon 35 g, bok choy 127 g, brown rice 7 g, chicken thighs 18 g'),
  meal('1558629517', 263, 167, 'cauliflower 64 g, tomatoes 64 g, almonds 39 g'),
];
